-- Configurable Time In / Time Out clock windows on attendance_policy_configurations

ALTER TABLE public.attendance_policy_configurations
  ADD COLUMN IF NOT EXISTS time_in_open time without time zone,
  ADD COLUMN IF NOT EXISTS time_in_close time without time zone NOT NULL DEFAULT time '17:00:00',
  ADD COLUMN IF NOT EXISTS time_out_open time without time zone,
  ADD COLUMN IF NOT EXISTS time_out_close time without time zone;

ALTER TABLE public.attendance_policy_configurations
  DROP CONSTRAINT IF EXISTS chk_attendance_policy_time_in_window,
  DROP CONSTRAINT IF EXISTS chk_attendance_policy_time_out_window;

ALTER TABLE public.attendance_policy_configurations
  ADD CONSTRAINT chk_attendance_policy_time_in_window
    CHECK (time_in_open IS NULL OR time_in_open < time_in_close),
  ADD CONSTRAINT chk_attendance_policy_time_out_window
    CHECK (time_out_open IS NULL OR time_out_close IS NULL OR time_out_open < time_out_close);

CREATE OR REPLACE FUNCTION private.resolve_attendance_clock_windows(p_date date)
 RETURNS TABLE(
   time_in_open time without time zone,
   time_in_close time without time zone,
   time_out_open time without time zone,
   time_out_close time without time zone
 )
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT
    p.time_in_open,
    COALESCE(p.time_in_close, time '17:00:00') AS time_in_close,
    p.time_out_open,
    p.time_out_close
  FROM (SELECT 1) AS dummy
  LEFT JOIN LATERAL (
    SELECT cfg.time_in_open, cfg.time_in_close, cfg.time_out_open, cfg.time_out_close
    FROM public.attendance_policy_configurations cfg
    WHERE cfg.active
      AND cfg.effective_from <= p_date
      AND (cfg.effective_until IS NULL OR cfg.effective_until >= p_date)
    ORDER BY cfg.effective_from DESC
    LIMIT 1
  ) p ON true;
$function$;

CREATE OR REPLACE FUNCTION public.guard_attendance_policy_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  business_date date := private.attendance_policy_business_date();
begin
  if OLD.effective_from <= business_date then
    if tg_op = 'DELETE' then
      raise exception 'Historical attendance policy cannot be deleted once effective.';
    end if;

    if NEW.late_threshold is distinct from OLD.late_threshold then
      raise exception 'Historical attendance policy threshold cannot change once effective.';
    end if;

    if NEW.effective_from is distinct from OLD.effective_from then
      raise exception 'Historical attendance policy start date cannot change once effective.';
    end if;

    if NEW.active is distinct from OLD.active then
      raise exception 'Historical attendance policy activation cannot change once effective.';
    end if;

    if OLD.effective_until < business_date
       and NEW.effective_until is distinct from OLD.effective_until then
      raise exception 'Completed historical attendance policy coverage cannot change.';
    end if;

    if OLD.effective_until is not null
       and OLD.effective_until < business_date
       and (
         NEW.time_in_open is distinct from OLD.time_in_open
         or NEW.time_in_close is distinct from OLD.time_in_close
         or NEW.time_out_open is distinct from OLD.time_out_open
         or NEW.time_out_close is distinct from OLD.time_out_close
       ) then
      raise exception 'Completed historical attendance policy clock windows cannot change.';
    end if;

    if NEW.effective_until is not null and NEW.effective_until < business_date then
      raise exception 'Historical attendance policy coverage cannot exclude an already-governed date.';
    end if;
  end if;

  return coalesce(NEW, OLD);
end;
$function$;

-- Backfill current open-ended active policy with default 5:00 PM Time Out open threshold
UPDATE public.attendance_policy_configurations
SET time_in_close = COALESCE(time_in_close, time '17:00:00'),
    time_out_open = COALESCE(time_out_open, time '17:00:00')
WHERE active
  AND effective_until IS NULL
  AND (time_out_open IS NULL OR time_in_close IS NULL);

DROP FUNCTION IF EXISTS public.schedule_attendance_policy(time without time zone, date, text);

CREATE OR REPLACE FUNCTION public.schedule_attendance_policy(
  p_late_threshold time without time zone,
  p_effective_from date,
  p_change_reason text,
  p_time_in_open time without time zone DEFAULT NULL::time without time zone,
  p_time_in_close time without time zone DEFAULT time '17:00:00',
  p_time_out_open time without time zone DEFAULT NULL::time without time zone,
  p_time_out_close time without time zone DEFAULT NULL::time without time zone
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := auth.uid();
  business_date date := private.attendance_policy_business_date();
  predecessor public.attendance_policy_configurations%rowtype;
  successor public.attendance_policy_configurations%rowtype;
  scheduled_id uuid;
begin
  if actor_id is null
     or (select public.get_my_role()) <> 'admin'::public.user_role
     or not private.user_has_any_module(ARRAY['attendance_policy'::text]) then
    raise exception 'Only Admin can schedule attendance policies.' using errcode = '42501';
  end if;

  if p_late_threshold is null
     or p_time_in_close is null
     or p_effective_from is null
     or nullif(btrim(p_change_reason), '') is null then
    raise exception 'Late threshold, Time In cutoff, future effective date, and change reason are required.' using errcode = '22023';
  end if;

  if p_time_in_open is not null and p_time_in_open >= p_time_in_close then
    raise exception 'Time In open time must be before Time In close cutoff.' using errcode = '22023';
  end if;

  if p_time_out_open is not null and p_time_out_close is not null and p_time_out_open >= p_time_out_close then
    raise exception 'Time Out open time must be before Time Out close cutoff.' using errcode = '22023';
  end if;

  if p_effective_from <= business_date then
    raise exception 'Effective date must be after the current Manila attendance date.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('attendance_policy_configuration_transition'));
  perform 1
  from public.attendance_policy_configurations policy
  where policy.active
  for update;

  if exists (
    select 1
    from public.attendance_policy_configurations policy
    where policy.active and policy.effective_from = p_effective_from
  ) then
    raise exception 'An active attendance policy already starts on that date.' using errcode = '23505';
  end if;

  select policy.*
  into predecessor
  from public.attendance_policy_configurations policy
  where policy.active and policy.effective_from < p_effective_from
  order by policy.effective_from desc
  limit 1
  for update;

  if not found then
    raise exception 'Attendance Policy integrity failure: predecessor policy was not found.';
  end if;

  if predecessor.effective_until is not null
     and predecessor.effective_until < p_effective_from - 1 then
    raise exception 'Attendance Policy integrity failure: scheduling would preserve an existing coverage gap.';
  end if;

  select policy.*
  into successor
  from public.attendance_policy_configurations policy
  where policy.active and policy.effective_from > p_effective_from
  order by policy.effective_from
  limit 1
  for update;

  update public.attendance_policy_configurations
  set effective_until = p_effective_from - 1,
      change_reason = format(
        'Replaced by future policy effective %s. %s',
        p_effective_from,
        btrim(p_change_reason)
      ),
      updated_by = actor_id
  where id = predecessor.id;

  insert into public.attendance_policy_configurations (
    late_threshold,
    time_in_open,
    time_in_close,
    time_out_open,
    time_out_close,
    effective_from,
    effective_until,
    active,
    change_reason,
    created_by,
    updated_by
  ) values (
    p_late_threshold,
    p_time_in_open,
    p_time_in_close,
    p_time_out_open,
    p_time_out_close,
    p_effective_from,
    case when successor.id is null then null else successor.effective_from - 1 end,
    true,
    btrim(p_change_reason),
    actor_id,
    actor_id
  )
  returning id into scheduled_id;

  return scheduled_id;
end;
$function$;

REVOKE ALL ON FUNCTION public.schedule_attendance_policy(
  time without time zone,
  date,
  text,
  time without time zone,
  time without time zone,
  time without time zone,
  time without time zone
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.schedule_attendance_policy(
  time without time zone,
  date,
  text,
  time without time zone,
  time without time zone,
  time without time zone,
  time without time zone
) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_current_attendance_clock_windows(
  p_time_in_open time without time zone,
  p_time_in_close time without time zone,
  p_time_out_open time without time zone,
  p_time_out_close time without time zone,
  p_change_reason text
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := auth.uid();
  business_date date := private.attendance_policy_business_date();
  current_policy public.attendance_policy_configurations%rowtype;
begin
  if actor_id is null
     or (select public.get_my_role()) <> 'admin'::public.user_role
     or not private.user_has_any_module(ARRAY['attendance_policy'::text]) then
    raise exception 'Only Admin with Attendance Policy access can update clock windows.' using errcode = '42501';
  end if;

  if p_time_in_close is null or nullif(btrim(p_change_reason), '') is null then
    raise exception 'Time In cutoff and change reason are required.' using errcode = '22023';
  end if;

  if p_time_in_open is not null and p_time_in_open >= p_time_in_close then
    raise exception 'Time In open time must be before Time In close cutoff.' using errcode = '22023';
  end if;

  if p_time_out_open is not null and p_time_out_close is not null and p_time_out_open >= p_time_out_close then
    raise exception 'Time Out open time must be before Time Out close cutoff.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('attendance_policy_configuration_transition'));

  select policy.*
  into current_policy
  from public.attendance_policy_configurations policy
  where policy.active
    and policy.effective_from <= business_date
    and (policy.effective_until is null or policy.effective_until >= business_date)
  order by policy.effective_from desc
  limit 1
  for update;

  if not found then
    raise exception 'No active attendance policy found for today (%).', business_date using errcode = 'P0002';
  end if;

  update public.attendance_policy_configurations
  set time_in_open = p_time_in_open,
      time_in_close = p_time_in_close,
      time_out_open = p_time_out_open,
      time_out_close = p_time_out_close,
      change_reason = btrim(p_change_reason),
      updated_by = actor_id
  where id = current_policy.id;

  return current_policy.id;
end;
$function$;

REVOKE ALL ON FUNCTION public.update_current_attendance_clock_windows(
  time without time zone,
  time without time zone,
  time without time zone,
  time without time zone,
  text
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.update_current_attendance_clock_windows(
  time without time zone,
  time without time zone,
  time without time zone,
  time without time zone,
  text
) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_my_time_in(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision DEFAULT NULL::double precision,
  p_position_timestamp timestamp with time zone DEFAULT NULL::timestamp with time zone
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_rider_id uuid;
  manila_now timestamptz := private.get_attendance_clock();
  today_date date := (manila_now at time zone 'Asia/Manila')::date;
  today_time time := (manila_now at time zone 'Asia/Manila')::time;
  v_time_in_open time;
  v_time_in_close time;
  pos_ts timestamptz;
  v_hub_id uuid;
  v_hub_name text;
  v_distance float;
  v_radius integer;
  log_id uuid;
  existing_log record;
begin
  if (select public.get_my_role()) <> 'rider'::public.user_role then
    raise exception 'UNAUTHORIZED: Only active Riders can record attendance.' using errcode = '42501';
  end if;

  actor_rider_id := public.get_my_rider_id();
  if actor_rider_id is null then
    raise exception 'RIDER_PROFILE_NOT_FOUND: No linked Rider profile found for session.' using errcode = '23503';
  end if;

  if not public.is_rider_operational_at(actor_rider_id, manila_now) then
    raise exception 'RIDER_NOT_OPERATIONAL: Rider is not active or employed.' using errcode = '42501';
  end if;

  select w.time_in_open, w.time_in_close
  into v_time_in_open, v_time_in_close
  from private.resolve_attendance_clock_windows(today_date) w;

  if v_time_in_open is not null and today_time < v_time_in_open then
    raise exception 'TIME_IN_TOO_EARLY: Time In opens at %.',
      to_char(v_time_in_open, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  if today_time >= v_time_in_close then
    raise exception 'ATTENDANCE_CLOSED: Today''s attendance closed at %.',
      to_char(v_time_in_close, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  pos_ts := coalesce(p_position_timestamp, manila_now);

  select v.hub_id, v.hub_name, v.distance_m, v.radius_m
  into v_hub_id, v_hub_name, v_distance, v_radius
  from private.validate_rider_hub_geofence(
    actor_rider_id,
    p_latitude,
    p_longitude,
    pos_ts,
    'time_in',
    today_date
  ) v;

  select id, time_in, time_out, source into existing_log
  from public.attendance_logs
  where rider_id = actor_rider_id and date = today_date;

  perform set_config('app.attendance_writer_context', jsonb_build_object(
    'change_source', 'face_scan_rpc',
    'actor_type', 'user',
    'actor_id', (select auth.uid()),
    'reason', 'Rider face scan Time In'
  )::text, true);

  if existing_log.id is not null then
    if existing_log.time_in is not null and existing_log.source <> 'system' then
      raise exception 'DUPLICATE_TIME_IN: Time In has already been recorded for today.' using errcode = '23505';
    end if;
    log_id := existing_log.id;
    update public.attendance_logs
    set time_in = manila_now,
        status = 'present'::public.attendance_status,
        source = 'face-scan'::public.attendance_source,
        notes = null,
        hub_id = v_hub_id,
        updated_at = manila_now
    where id = log_id;
  else
    log_id := gen_random_uuid();
    insert into public.attendance_logs (
      id, rider_id, hub_id, date, time_in, status, source, notes, created_at, updated_at
    ) values (
      log_id, actor_rider_id, v_hub_id, today_date, manila_now,
      'present'::public.attendance_status, 'face-scan'::public.attendance_source, null,
      manila_now, manila_now
    );
  end if;

  insert into public.attendance_geofence_events (
    attendance_log_id,
    rider_id,
    hub_id,
    event_type,
    latitude,
    longitude,
    accuracy_meters,
    distance_meters,
    attendance_radius_m,
    position_timestamp,
    recorded_at
  ) values (
    log_id,
    actor_rider_id,
    v_hub_id,
    'time_in',
    p_latitude,
    p_longitude,
    p_accuracy,
    v_distance,
    v_radius,
    pos_ts,
    manila_now
  )
  on conflict (attendance_log_id, event_type) do nothing;

  return jsonb_build_object(
    'attendance_log_id', log_id,
    'rider_id', actor_rider_id,
    'hub_id', v_hub_id,
    'hub_name', v_hub_name,
    'date', today_date,
    'time_in', manila_now,
    'distance_meters', round(v_distance::numeric, 1),
    'attendance_radius_m', v_radius,
    'status', 'present'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_my_time_out(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision DEFAULT NULL::double precision,
  p_position_timestamp timestamp with time zone DEFAULT NULL::timestamp with time zone
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_rider_id uuid;
  manila_now timestamptz := private.get_attendance_clock();
  today_date date := (manila_now at time zone 'Asia/Manila')::date;
  today_time time := (manila_now at time zone 'Asia/Manila')::time;
  v_time_out_open time;
  v_time_out_close time;
  pos_ts timestamptz;
  v_hub_id uuid;
  v_hub_name text;
  v_distance float;
  v_radius integer;
  log_row record;
begin
  if (select public.get_my_role()) <> 'rider'::public.user_role then
    raise exception 'UNAUTHORIZED: Only active Riders can record attendance.' using errcode = '42501';
  end if;

  actor_rider_id := public.get_my_rider_id();
  if actor_rider_id is null then
    raise exception 'RIDER_PROFILE_NOT_FOUND: No linked Rider profile found for session.' using errcode = '23503';
  end if;

  if not public.is_rider_operational_at(actor_rider_id, manila_now) then
    raise exception 'RIDER_NOT_OPERATIONAL: Rider is not active or employed.' using errcode = '42501';
  end if;

  select id, time_in, time_out, hub_id into log_row
  from public.attendance_logs
  where rider_id = actor_rider_id and date = today_date;

  if log_row.id is null or log_row.time_in is null then
    raise exception 'NO_ACTIVE_SHIFT: No active Time In record found for today.' using errcode = '23514';
  end if;

  if log_row.time_out is not null then
    raise exception 'ALREADY_TIMED_OUT: Time Out has already been recorded for today.' using errcode = '23514';
  end if;

  select w.time_out_open, w.time_out_close
  into v_time_out_open, v_time_out_close
  from private.resolve_attendance_clock_windows(today_date) w;

  if v_time_out_open is not null and today_time < v_time_out_open then
    raise exception 'TIME_OUT_TOO_EARLY: Time Out opens at %.',
      to_char(v_time_out_open, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  if v_time_out_close is not null and today_time >= v_time_out_close then
    raise exception 'TIME_OUT_CLOSED: Time Out closed at %.',
      to_char(v_time_out_close, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  pos_ts := coalesce(p_position_timestamp, manila_now);

  select v.hub_id, v.hub_name, v.distance_m, v.radius_m
  into v_hub_id, v_hub_name, v_distance, v_radius
  from private.validate_rider_hub_geofence(
    actor_rider_id,
    p_latitude,
    p_longitude,
    pos_ts,
    'time_out',
    today_date
  ) v;

  perform set_config('app.attendance_writer_context', jsonb_build_object(
    'change_source', 'face_scan_rpc',
    'actor_type', 'user',
    'actor_id', (select auth.uid()),
    'reason', 'Rider face scan Time Out'
  )::text, true);

  update public.attendance_logs
  set time_out = manila_now,
      updated_at = manila_now
  where id = log_row.id;

  insert into public.attendance_geofence_events (
    attendance_log_id,
    rider_id,
    hub_id,
    event_type,
    latitude,
    longitude,
    accuracy_meters,
    distance_meters,
    attendance_radius_m,
    position_timestamp,
    recorded_at
  ) values (
    log_row.id,
    actor_rider_id,
    v_hub_id,
    'time_out',
    p_latitude,
    p_longitude,
    p_accuracy,
    v_distance,
    v_radius,
    pos_ts,
    manila_now
  )
  on conflict (attendance_log_id, event_type) do nothing;

  return jsonb_build_object(
    'attendance_log_id', log_row.id,
    'rider_id', actor_rider_id,
    'hub_id', v_hub_id,
    'hub_name', v_hub_name,
    'date', today_date,
    'time_out', manila_now,
    'distance_meters', round(v_distance::numeric, 1),
    'attendance_radius_m', v_radius
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_offline_rider_time_in(
  p_latitude double precision,
  p_longitude double precision,
  p_captured_at timestamp with time zone,
  p_accuracy double precision DEFAULT NULL::double precision
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_rider_id uuid;
  v_now timestamptz := private.get_attendance_clock();
  v_work_date date;
  v_work_time time;
  v_time_in_open time;
  v_time_in_close time;
  v_hub_id uuid;
  v_hub_name text;
  v_hub_lat numeric(10, 7);
  v_hub_lng numeric(10, 7);
  v_hub_radius integer;
  v_distance float;
  log_id uuid;
  existing_log record;
begin
  if (select public.get_my_role()) <> 'rider'::public.user_role then
    raise exception 'UNAUTHORIZED: Only active Riders can sync attendance.' using errcode = '42501';
  end if;

  actor_rider_id := public.get_my_rider_id();
  if actor_rider_id is null then
    raise exception 'RIDER_PROFILE_NOT_FOUND: No linked Rider profile found for session.' using errcode = '23503';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180 then
    raise exception 'INVALID_COORDINATES: Latitude must be between -90 and 90, and longitude between -180 and 180.'
      using errcode = '23514';
  end if;

  if p_captured_at is null then
    raise exception 'MISSING_GPS_TIMESTAMP: Offline capture timestamp is required.' using errcode = '23514';
  end if;

  if p_captured_at > (v_now + interval '60 seconds') then
    raise exception 'FUTURE_GPS_TIMESTAMP: Offline capture timestamp cannot be in the future.' using errcode = '23514';
  end if;

  if (v_now - p_captured_at) > interval '24 hours' then
    raise exception 'EXPIRED_OFFLINE_ATTENDANCE: Offline Time In is older than 24 hours and must be resolved by HR.'
      using errcode = '23514';
  end if;

  v_work_date := (p_captured_at at time zone 'Asia/Manila')::date;
  v_work_time := (p_captured_at at time zone 'Asia/Manila')::time;

  select w.time_in_open, w.time_in_close
  into v_time_in_open, v_time_in_close
  from private.resolve_attendance_clock_windows(v_work_date) w;

  if v_time_in_open is not null and v_work_time < v_time_in_open then
    raise exception 'TIME_IN_TOO_EARLY: Time In window (%) had not opened when this offline Time In was captured.',
      to_char(v_time_in_open, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  if v_work_time >= v_time_in_close then
    raise exception 'ATTENDANCE_CLOSED: Attendance cutoff (%) had already passed when this offline Time In was captured.',
      to_char(v_time_in_close, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  if not public.is_rider_operational_at(actor_rider_id, p_captured_at) then
    raise exception 'RIDER_NOT_OPERATIONAL: Rider is not active or employed.' using errcode = '42501';
  end if;

  v_hub_id := private.resolve_rider_attendance_hub(actor_rider_id, v_work_date);
  if v_hub_id is null then
    raise exception 'NO_ASSIGNED_HUB: No assigned Hub was found for your account.' using errcode = '23514';
  end if;

  select h.name, h.latitude, h.longitude, h.attendance_radius_m
  into v_hub_name, v_hub_lat, v_hub_lng, v_hub_radius
  from public.hubs h
  where h.id = v_hub_id;

  if not found or v_hub_lat is null or v_hub_lng is null or v_hub_radius is null then
    raise exception 'HUB_GEOFENCE_NOT_CONFIGURED: Attendance location has not been configured for your Hub.'
      using errcode = '23514';
  end if;

  v_distance := public.calculate_distance(p_latitude, p_longitude, v_hub_lat::float, v_hub_lng::float);
  if v_distance > v_hub_radius then
    raise exception 'OUTSIDE_HUB_GEOFENCE: You were %m from %, which exceeds the %m attendance radius.',
      round(v_distance::numeric, 1), v_hub_name, v_hub_radius
      using errcode = '23514';
  end if;

  select id, time_in, time_out, source into existing_log
  from public.attendance_logs
  where rider_id = actor_rider_id and date = v_work_date;

  if existing_log.id is not null and existing_log.time_in is not null and existing_log.source <> 'system' then
    return jsonb_build_object(
      'attendance_log_id', existing_log.id,
      'rider_id', actor_rider_id,
      'hub_id', v_hub_id,
      'hub_name', v_hub_name,
      'date', v_work_date,
      'time_in', existing_log.time_in,
      'already_recorded', true,
      'status', 'present'
    );
  end if;

  perform set_config('app.attendance_writer_context', jsonb_build_object(
    'change_source', 'offline_sync_rpc',
    'actor_type', 'user',
    'actor_id', (select auth.uid()),
    'reason', 'Rider offline face scan Time In synced on reconnect'
  )::text, true);

  if existing_log.id is not null then
    log_id := existing_log.id;
    update public.attendance_logs
    set time_in = p_captured_at,
        status = 'present'::public.attendance_status,
        source = 'face-scan'::public.attendance_source,
        notes = 'Synced from offline mobile queue',
        hub_id = v_hub_id,
        updated_at = v_now
    where id = log_id;
  else
    log_id := gen_random_uuid();
    insert into public.attendance_logs (
      id, rider_id, hub_id, date, time_in, status, source, notes, created_at, updated_at
    ) values (
      log_id, actor_rider_id, v_hub_id, v_work_date, p_captured_at,
      'present'::public.attendance_status, 'face-scan'::public.attendance_source,
      'Synced from offline mobile queue', v_now, v_now
    );
  end if;

  insert into public.attendance_geofence_events (
    attendance_log_id,
    rider_id,
    hub_id,
    event_type,
    latitude,
    longitude,
    accuracy_meters,
    distance_meters,
    attendance_radius_m,
    position_timestamp,
    recorded_at
  ) values (
    log_id,
    actor_rider_id,
    v_hub_id,
    'time_in',
    p_latitude,
    p_longitude,
    p_accuracy,
    v_distance,
    v_hub_radius,
    p_captured_at,
    v_now
  )
  on conflict (attendance_log_id, event_type) do nothing;

  return jsonb_build_object(
    'attendance_log_id', log_id,
    'rider_id', actor_rider_id,
    'hub_id', v_hub_id,
    'hub_name', v_hub_name,
    'date', v_work_date,
    'time_in', p_captured_at,
    'distance_meters', round(v_distance::numeric, 1),
    'attendance_radius_m', v_hub_radius,
    'already_recorded', false,
    'status', 'present'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_offline_rider_time_out(
  p_latitude double precision,
  p_longitude double precision,
  p_captured_at timestamp with time zone,
  p_accuracy double precision DEFAULT NULL::double precision
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_rider_id uuid;
  v_now timestamptz := private.get_attendance_clock();
  v_work_date date;
  v_work_time time;
  v_time_out_open time;
  v_time_out_close time;
  v_hub_id uuid;
  v_hub_name text;
  v_hub_lat numeric(10, 7);
  v_hub_lng numeric(10, 7);
  v_hub_radius integer;
  v_distance float;
  log_row record;
begin
  if (select public.get_my_role()) <> 'rider'::public.user_role then
    raise exception 'UNAUTHORIZED: Only active Riders can sync attendance.' using errcode = '42501';
  end if;

  actor_rider_id := public.get_my_rider_id();
  if actor_rider_id is null then
    raise exception 'RIDER_PROFILE_NOT_FOUND: No linked Rider profile found for session.' using errcode = '23503';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180 then
    raise exception 'INVALID_COORDINATES: Latitude must be between -90 and 90, and longitude between -180 and 180.'
      using errcode = '23514';
  end if;

  if p_captured_at is null then
    raise exception 'MISSING_GPS_TIMESTAMP: Offline capture timestamp is required.' using errcode = '23514';
  end if;

  if p_captured_at > (v_now + interval '60 seconds') then
    raise exception 'FUTURE_GPS_TIMESTAMP: Offline capture timestamp cannot be in the future.' using errcode = '23514';
  end if;

  if (v_now - p_captured_at) > interval '24 hours' then
    raise exception 'EXPIRED_OFFLINE_ATTENDANCE: Offline Time Out is older than 24 hours and must be resolved by HR.'
      using errcode = '23514';
  end if;

  v_work_date := (p_captured_at at time zone 'Asia/Manila')::date;
  v_work_time := (p_captured_at at time zone 'Asia/Manila')::time;

  if not public.is_rider_operational_at(actor_rider_id, p_captured_at) then
    raise exception 'RIDER_NOT_OPERATIONAL: Rider is not active or employed.' using errcode = '42501';
  end if;

  select id, time_in, time_out, hub_id into log_row
  from public.attendance_logs
  where rider_id = actor_rider_id and date = v_work_date;

  if log_row.id is null or log_row.time_in is null then
    raise exception 'NO_ACTIVE_SHIFT: No active Time In record found for %.', v_work_date using errcode = '23514';
  end if;

  if log_row.time_out is not null then
    return jsonb_build_object(
      'attendance_log_id', log_row.id,
      'rider_id', actor_rider_id,
      'date', v_work_date,
      'time_out', log_row.time_out,
      'already_recorded', true
    );
  end if;

  select w.time_out_open, w.time_out_close
  into v_time_out_open, v_time_out_close
  from private.resolve_attendance_clock_windows(v_work_date) w;

  if v_time_out_open is not null and v_work_time < v_time_out_open then
    raise exception 'TIME_OUT_TOO_EARLY: Time Out window (%) had not opened when this offline Time Out was captured.',
      to_char(v_time_out_open, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  if v_time_out_close is not null and v_work_time >= v_time_out_close then
    raise exception 'TIME_OUT_CLOSED: Time Out window (%) had already closed when this offline Time Out was captured.',
      to_char(v_time_out_close, 'FMHH12:MI AM')
      using errcode = '23514';
  end if;

  if p_captured_at < log_row.time_in then
    raise exception 'INVALID_TIME_OUT: Time Out cannot precede Time In.' using errcode = '23514';
  end if;

  v_hub_id := coalesce(log_row.hub_id, private.resolve_rider_attendance_hub(actor_rider_id, v_work_date));
  select h.name, h.latitude, h.longitude, h.attendance_radius_m
  into v_hub_name, v_hub_lat, v_hub_lng, v_hub_radius
  from public.hubs h
  where h.id = v_hub_id;

  if not found or v_hub_lat is null or v_hub_lng is null or v_hub_radius is null then
    raise exception 'HUB_GEOFENCE_NOT_CONFIGURED: Attendance location has not been configured for your Hub.'
      using errcode = '23514';
  end if;

  v_distance := public.calculate_distance(p_latitude, p_longitude, v_hub_lat::float, v_hub_lng::float);
  if v_distance > v_hub_radius then
    raise exception 'OUTSIDE_HUB_GEOFENCE: You were %m from %, which exceeds the %m attendance radius.',
      round(v_distance::numeric, 1), v_hub_name, v_hub_radius
      using errcode = '23514';
  end if;

  perform set_config('app.attendance_writer_context', jsonb_build_object(
    'change_source', 'offline_sync_rpc',
    'actor_type', 'user',
    'actor_id', (select auth.uid()),
    'reason', 'Rider offline face scan Time Out synced on reconnect'
  )::text, true);

  update public.attendance_logs
  set time_out = p_captured_at,
      updated_at = v_now
  where id = log_row.id;

  insert into public.attendance_geofence_events (
    attendance_log_id,
    rider_id,
    hub_id,
    event_type,
    latitude,
    longitude,
    accuracy_meters,
    distance_meters,
    attendance_radius_m,
    position_timestamp,
    recorded_at
  ) values (
    log_row.id,
    actor_rider_id,
    v_hub_id,
    'time_out',
    p_latitude,
    p_longitude,
    p_accuracy,
    v_distance,
    v_hub_radius,
    p_captured_at,
    v_now
  )
  on conflict (attendance_log_id, event_type) do nothing;

  return jsonb_build_object(
    'attendance_log_id', log_row.id,
    'rider_id', actor_rider_id,
    'hub_id', v_hub_id,
    'hub_name', v_hub_name,
    'date', v_work_date,
    'time_out', p_captured_at,
    'distance_meters', round(v_distance::numeric, 1),
    'attendance_radius_m', v_hub_radius,
    'already_recorded', false
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.finalize_daily_attendance_for_moment(p_moment timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  business_date date;
  business_time time;
  v_time_in_close time;
  inserted_count integer;
begin
  if p_moment is null then
    raise exception 'Attendance finalization moment is required.' using errcode = '22004';
  end if;

  business_date := (p_moment at time zone 'Asia/Manila')::date;
  business_time := (p_moment at time zone 'Asia/Manila')::time;

  select w.time_in_close
  into v_time_in_close
  from private.resolve_attendance_clock_windows(business_date) w;

  if business_time < v_time_in_close then
    return 0;
  end if;

  perform set_config('app.attendance_writer_context', jsonb_build_object(
    'change_source', 'daily_finalizer',
    'actor_type', 'system',
    'actor_id', null,
    'reason', 'Auto-generated absent record by system cutoff'
  )::text, true);

  with inserted as (
    insert into public.attendance_logs (
      rider_id,
      date,
      time_in,
      time_out,
      status,
      source,
      notes
    )
    select
      rider.id,
      business_date,
      null,
      null,
      'absent'::public.attendance_status,
      'system'::public.attendance_source,
      'Auto-generated absent record by system cutoff'
    from public.riders rider
    where public.is_rider_employed_on(rider.id, business_date)
      and not exists (
        select 1
        from public.attendance_logs attendance
        where attendance.rider_id = rider.id
          and attendance.date = business_date
      )
    on conflict (rider_id, date) do nothing
    returning 1
  )
  select count(*)::integer into inserted_count from inserted;

  return inserted_count;
end;
$function$;
