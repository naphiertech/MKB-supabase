-- Compressed biometric verification capture photos for Time-In and Time-Out

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attendance-captures',
  'attendance-captures',
  false,
  153600,
  array['image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.attendance_logs
  add column if not exists time_in_photo_path text,
  add column if not exists time_out_photo_path text;

create or replace view public.v_attendance_summary
with (security_invoker = true)
as
select a.id,
       a.rider_id,
       r.name as rider_name,
       coalesce(nullif(r.face_image_url, ''), nullif(r.avatar_url, ''), '') as rider_avatar,
       coalesce(r.mkb_id, '') as rider_code,
       r.zone_id,
       coalesce(z.name, 'Unassigned') as zone_name,
       a.date,
       to_char(a.time_in at time zone 'Asia/Manila', 'HH24:MI') as time_in,
       to_char(a.time_out at time zone 'Asia/Manila', 'HH24:MI') as time_out,
       a.time_in as raw_time_in,
       a.time_out as raw_time_out,
       a.hours,
       a.notes,
       a.source,
       a.status as log_status,
       r.lat,
       r.lng,
       case
         when a.status = 'late'::public.attendance_status
           or (a.time_in at time zone 'Asia/Manila')::time > coalesce(policy.late_threshold, time '08:15:00') then 'Late'
         when a.time_in is not null and a.time_out is not null then 'Complete'
         when a.time_in is not null then 'Incomplete'
         else 'Absent'
       end as hr_status,
       a.hub_id,
       case
         when a.time_in is null then 'Absent'
         when a.time_out is not null then 'Complete'
         when a.date < (clock_timestamp() at time zone 'Asia/Manila')::date then 'Missing Time Out'
         else 'Active'
       end as completion_status,
       a.time_in_photo_path,
       a.time_out_photo_path
from public.attendance_logs a
left join public.riders r on r.id = a.rider_id
left join public.zones z on z.id = r.zone_id
left join lateral (
  select policy.late_threshold
  from public.attendance_policy_configurations policy
  where policy.active
    and policy.effective_from <= a.date
    and (policy.effective_until is null or policy.effective_until >= a.date)
  order by policy.effective_from desc
  limit 1
) policy on true;

grant select on public.v_attendance_summary to authenticated;

drop policy if exists "Admin, HR, and owning Rider can read attendance captures" on storage.objects;
drop policy if exists "Riders can upload own attendance capture photos" on storage.objects;
drop policy if exists "Riders can replace own attendance capture photos" on storage.objects;

create policy "Admin, HR, and owning Rider can read attendance captures"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'attendance-captures'
    and (
      (select public.get_my_role()) in ('admin'::public.user_role, 'hr'::public.user_role)
      or (
        (select public.get_my_role()) = 'rider'::public.user_role
        and (storage.foldername(name))[1] = 'riders'
        and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
      )
    )
  );

create policy "Riders can upload own attendance capture photos"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'attendance-captures'
    and (select public.get_my_role()) = 'rider'::public.user_role
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[1] = 'riders'
    and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
    and (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and storage.filename(name) ~* '^(time_in|time_out)\.(jpg|webp)$'
    and exists (
      select 1
      from public.attendance_logs l
      where l.id::text = (storage.foldername(name))[3]
        and l.rider_id = (select public.get_my_rider_id())
    )
  );

create policy "Riders can replace own attendance capture photos"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'attendance-captures'
    and (select public.get_my_role()) = 'rider'::public.user_role
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[1] = 'riders'
    and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
  )
  with check (
    bucket_id = 'attendance-captures'
    and (select public.get_my_role()) = 'rider'::public.user_role
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[1] = 'riders'
    and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
    and (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and storage.filename(name) ~* '^(time_in|time_out)\.(jpg|webp)$'
    and exists (
      select 1
      from public.attendance_logs l
      where l.id::text = (storage.foldername(name))[3]
        and l.rider_id = (select public.get_my_rider_id())
    )
  );

create or replace function public.attach_my_attendance_photo(
  p_attendance_log_id uuid,
  p_event_type text,
  p_storage_path text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_rider_id uuid;
  expected_pattern text;
begin
  if (select public.get_my_role()) <> 'rider'::public.user_role then
    raise exception 'UNAUTHORIZED: Only active Riders can attach attendance captures.' using errcode = '42501';
  end if;

  actor_rider_id := public.get_my_rider_id();
  if actor_rider_id is null then
    raise exception 'RIDER_PROFILE_NOT_FOUND: No linked Rider profile found for session.' using errcode = '23503';
  end if;

  if p_attendance_log_id is null then
    raise exception 'ATTENDANCE_LOG_REQUIRED: Attendance log ID is required.' using errcode = '22004';
  end if;

  if p_event_type not in ('time_in', 'time_out') then
    raise exception 'INVALID_CAPTURE_EVENT: Event type must be time_in or time_out.' using errcode = '22023';
  end if;

  expected_pattern := '^riders/' || actor_rider_id::text || '/' || p_attendance_log_id::text || '/' || p_event_type || '\.(jpg|webp)$';
  if p_storage_path is null or p_storage_path !~* expected_pattern then
    raise exception 'INVALID_CAPTURE_PATH: Storage path does not match the caller attendance record.' using errcode = '23514';
  end if;

  perform set_config('app.attendance_writer_context', jsonb_build_object(
    'change_source', 'face_scan_rpc',
    'actor_type', 'user',
    'actor_id', (select auth.uid()),
    'reason', 'Attach biometric capture photo'
  )::text, true);

  if p_event_type = 'time_in' then
    update public.attendance_logs
    set time_in_photo_path = p_storage_path
    where id = p_attendance_log_id
      and rider_id = actor_rider_id;
  else
    update public.attendance_logs
    set time_out_photo_path = p_storage_path
    where id = p_attendance_log_id
      and rider_id = actor_rider_id;
  end if;

  return found;
end;
$$;

revoke all on function public.attach_my_attendance_photo(uuid, text, text) from public;
grant execute on function public.attach_my_attendance_photo(uuid, text, text) to authenticated;
