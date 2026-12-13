-- Audit Batch 1: Core table privileges, notifications RLS/update guards,
-- purge authorization, unauthorized login attempt sanitization, and activity_logs actor integrity.

-- Ensure legacy user employment profile columns exist across all environments.
alter table public.users
  add column if not exists employment_type text,
  add column if not exists date_of_hire date,
  add column if not exists notes text;

-- 1. Restore required core privileges for authenticated workflows (Option A).
-- RLS policies, hub guards, and module triggers continue enforcing per-role/per-hub boundaries.
grant insert on table public.users to authenticated;
grant insert, update, delete on table public.riders to authenticated;

-- Prevent riders from mutating sensitive employment/hub/identity columns on their own rider row.
create or replace function private.guard_rider_self_update_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and current_user = 'authenticated'
     and (select public.get_my_role()) = 'rider'::public.user_role then
    if new.id is distinct from old.id
       or new.mkb_id is distinct from old.mkb_id
       or new.email is distinct from old.email
       or new.hub_id is distinct from old.hub_id
       or new.zone_id is distinct from old.zone_id
       or new.home_hub_id is distinct from old.home_hub_id
       or new.home_zone_id is distinct from old.home_zone_id
       or new.date_of_hire is distinct from old.date_of_hire
       or new.employment_type is distinct from old.employment_type then
      raise exception 'Riders cannot modify identity, hub, zone, or employment attributes.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_rider_self_update_fields() from public, anon, authenticated;

drop trigger if exists trg_guard_rider_self_update_fields on public.riders;
drop trigger if exists trg_000_guard_rider_self_update_fields on public.riders;
create trigger trg_000_guard_rider_self_update_fields
before update on public.riders
for each row execute function private.guard_rider_self_update_fields();

-- Prevent riders from deleting rider records directly at statement level before RLS 0-row filtering.
create or replace function private.block_rider_delete_riders()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and current_user = 'authenticated'
     and (select public.get_my_role()) = 'rider'::public.user_role then
    raise exception 'Riders cannot delete rider records.'
      using errcode = '42501';
  end if;
  return null;
end;
$$;

revoke all on function private.block_rider_delete_riders() from public, anon, authenticated;

drop trigger if exists trg_000_block_rider_delete_riders on public.riders;
create trigger trg_000_block_rider_delete_riders
before delete on public.riders
for each statement execute function private.block_rider_delete_riders();

-- Prevent archived riders from updating rider records before RLS USING filters 0 rows.
create or replace function private.block_archived_rider_update_riders()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and current_user = 'authenticated'
     and (select public.get_my_role()) = 'rider'::public.user_role
     and not public.is_user_currently_employed((select auth.uid())) then
    raise exception 'Archived Riders cannot update rider records.'
      using errcode = '42501';
  end if;
  return null;
end;
$$;

revoke all on function private.block_archived_rider_update_riders() from public, anon, authenticated;

drop trigger if exists trg_000_block_archived_rider_update_riders on public.riders;
create trigger trg_000_block_archived_rider_update_riders
before update on public.riders
for each statement execute function private.block_archived_rider_update_riders();

-- 2. Harden public.notifications INSERT policy (replace WITH CHECK (true)) and immutable content UPDATE trigger.
drop policy if exists "Authenticated users can insert notifications" on public.notifications;
create policy "Authenticated users can insert notifications"
on public.notifications for insert to authenticated
with check (
  (
    (select public.get_my_role()) in ('admin'::public.user_role, 'hr'::public.user_role, 'payroll'::public.user_role)
    and (sender_id is null or sender_id = (select auth.uid()))
  )
  or (
    (select public.get_my_role()) = 'rider'::public.user_role
    and rider_id = (select public.get_my_rider_id())
    and recipient_id is null
    and (sender_id is null or sender_id = (select auth.uid()))
    and target_roles <@ array['admin'::public.user_role, 'hr'::public.user_role]
    and cardinality(target_roles) >= 1
    and category in ('attendance', 'geofence', 'account')
    and type in ('attendance', 'violation', 'system')
  )
);

create or replace function private.guard_notification_content_immutability()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and current_user = 'authenticated'
     and coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    if new.id is distinct from old.id
       or new.sender_id is distinct from old.sender_id
       or new.recipient_id is distinct from old.recipient_id
       or new.rider_id is distinct from old.rider_id
       or new.violation_id is distinct from old.violation_id
       or new.hub_id is distinct from old.hub_id
       or new.target_roles is distinct from old.target_roles
       or new.type is distinct from old.type
       or new.category is distinct from old.category
       or new.priority is distinct from old.priority
       or new.title is distinct from old.title
       or new.message is distinct from old.message
       or new.action_link is distinct from old.action_link
       or new.metadata is distinct from old.metadata
       or new.created_at is distinct from old.created_at then
      raise exception 'Only read, archive, and trash state may be updated on notifications.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_notification_content_immutability() from public, anon, authenticated;

drop trigger if exists trg_guard_notification_content_immutability on public.notifications;
create trigger trg_guard_notification_content_immutability
before update on public.notifications
for each row execute function private.guard_notification_content_immutability();

-- 3. Restrict purge_expired_trash_notifications() to Admin / service_role with strict search_path.
create or replace function public.purge_expired_trash_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_count integer;
begin
  if (select auth.uid()) is not null
     and (select public.get_my_role()) <> 'admin'::public.user_role then
    raise exception 'Only Admin can purge expired trash notifications.'
      using errcode = '42501';
  end if;

  delete from public.notifications
  where deleted_at is not null
    and deleted_at < now() - interval '30 days';

  get diagnostics v_deleted_count = row_count;
  return v_deleted_count;
end;
$$;

revoke all on function public.purge_expired_trash_notifications() from public, anon;
grant execute on function public.purge_expired_trash_notifications() to authenticated, service_role;

-- 4. Prevent anonymous user/rider attribution spoofing and unbounded payloads in log_unauthorized_auth_attempt.
create or replace function public.log_unauthorized_auth_attempt(
  p_email text,
  p_provider text default 'google',
  p_reason text default 'Unregistered account',
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_uid uuid := (select auth.uid());
  v_user_id uuid := null;
  v_rider_id uuid := null;
  v_email text := left(coalesce(nullif(btrim(p_email), ''), 'unknown'), 255);
  v_provider text := left(coalesce(nullif(btrim(p_provider), ''), 'OAuth'), 64);
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'Access denied'), 500);
  v_safe_metadata jsonb;
begin
  -- Only bind user_id / rider_id when the caller holds an authenticated Supabase session.
  if v_actor_uid is not null then
    select id, rider_id into v_user_id, v_rider_id
    from public.users
    where id = v_actor_uid
    limit 1;
    v_user_id := coalesce(v_user_id, v_actor_uid);
  end if;

  v_safe_metadata := case
    when p_metadata is null or jsonb_typeof(p_metadata) <> 'object' then '{}'::jsonb
    when octet_length(p_metadata::text) > 4096 then jsonb_build_object('truncated', true)
    else p_metadata
  end;

  insert into public.activity_logs (
    user_id,
    rider_id,
    event_type,
    description,
    metadata,
    created_at
  ) values (
    v_user_id,
    v_rider_id,
    'unauthorized_login_attempt',
    format('Blocked %s login attempt for unregistered or unauthorized email: %s (%s)', v_provider, v_email, v_reason),
    v_safe_metadata || jsonb_build_object(
      'attempted_email', v_email,
      'provider', v_provider,
      'reason', v_reason
    ),
    now()
  );
end;
$$;

-- 5. Enforce actor ownership on direct authenticated inserts to public.activity_logs.
create or replace function private.enforce_activity_log_actor()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and (select auth.uid()) is not null then
    new.user_id := (select auth.uid());
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_activity_log_actor() from public, anon, authenticated;

drop trigger if exists trg_enforce_activity_log_actor on public.activity_logs;
create trigger trg_enforce_activity_log_actor
before insert on public.activity_logs
for each row execute function private.enforce_activity_log_actor();

drop policy if exists "All authenticated users can insert activity logs" on public.activity_logs;
create policy "All authenticated users can insert activity logs"
  on public.activity_logs for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- 6. Target authenticated explicitly on restrictive module_violations_*_guard policies.
drop policy if exists module_violations_select_guard on public.violations;
create policy module_violations_select_guard on public.violations
  as restrictive for select to authenticated
  using (private.user_has_any_module(array['monitoring','dashboard','geofence','attendance','reports']));

drop policy if exists module_violations_insert_guard on public.violations;
create policy module_violations_insert_guard on public.violations
  as restrictive for insert to authenticated
  with check (private.user_has_any_module(array['monitoring','geofence']));

drop policy if exists module_violations_update_guard on public.violations;
create policy module_violations_update_guard on public.violations
  as restrictive for update to authenticated
  using (private.user_has_any_module(array['monitoring','geofence']))
  with check (private.user_has_any_module(array['monitoring','geofence']));

drop policy if exists module_violations_delete_guard on public.violations;
create policy module_violations_delete_guard on public.violations
  as restrictive for delete to authenticated
  using (private.user_has_any_module(array['monitoring','geofence']));

-- 7. Check archive/employment lifecycle BEFORE historical activity shortcuts,
-- and apply date_of_hire / post-17:00 Manila onboarding rules only when date_of_hire is set.
create or replace function public.is_rider_employed_on(p_rider_id uuid, p_business_date date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when p_rider_id is null or p_business_date is null then false
    when exists (select 1 from public.users u where u.rider_id = p_rider_id) then coalesce((
      select case
        when u.archive_effective_date is not null
          and p_business_date >= u.archive_effective_date
          and not (
            u.employment_status <> 'archived'::public.employment_status
            and u.restored_at is not null
            and p_business_date >= (u.restored_at at time zone 'Asia/Manila')::date
          ) then false
        when u.archive_effective_date is null
          and u.employment_status <> 'active'::public.employment_status then false
        when exists (
          select 1
          from public.attendance_logs al
          where al.rider_id = p_rider_id
            and al.date = p_business_date
            and al.time_in is not null
        ) or exists (
          select 1
          from public.parcel_logs pl
          where pl.rider_id = p_rider_id
            and pl.date = p_business_date
        ) then true
        when coalesce(r.date_of_hire, u.date_of_hire) is not null
          and p_business_date < coalesce(r.date_of_hire, u.date_of_hire) then false
        when coalesce(r.date_of_hire, u.date_of_hire) is not null
          and p_business_date = coalesce(r.date_of_hire, u.date_of_hire)
          and coalesce(r.date_of_hire, u.date_of_hire) = (coalesce(r.created_at, u.created_at) at time zone 'Asia/Manila')::date
          and (coalesce(r.created_at, u.created_at) at time zone 'Asia/Manila')::time >= time '17:00:00' then false
        else true
      end
      from public.users u
      left join public.riders r on r.id = u.rider_id
      where u.rider_id = p_rider_id
    ), false)
    when exists (
      select 1
      from public.attendance_logs al
      where al.rider_id = p_rider_id
        and al.date = p_business_date
        and al.time_in is not null
    ) or exists (
      select 1
      from public.parcel_logs pl
      where pl.rider_id = p_rider_id
        and pl.date = p_business_date
    ) then true
    else coalesce((
      select case
        when r.date_of_hire is null then true
        else
          p_business_date >= r.date_of_hire
          and not (
            p_business_date = r.date_of_hire
            and r.date_of_hire = (r.created_at at time zone 'Asia/Manila')::date
            and (r.created_at at time zone 'Asia/Manila')::time >= time '17:00:00'
          )
      end
      from public.riders r
      where r.id = p_rider_id
    ), false)
  end
$function$;
