-- Supporting proof image attachments for Rider Leave & Absence requests

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'absence-proofs',
  'absence-proofs',
  false,
  524288,
  array['image/jpeg', 'image/webp', 'image/png']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.rider_absence_requests
  add column if not exists proof_image_path text;

drop policy if exists "Admin, HR, and owning Rider can read absence proofs" on storage.objects;
drop policy if exists "Riders can upload own absence proofs" on storage.objects;
drop policy if exists "Riders can replace own absence proofs" on storage.objects;

create policy "Admin, HR, and owning Rider can read absence proofs"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'absence-proofs'
    and (
      (select public.get_my_role()) in ('admin'::public.user_role, 'hr'::public.user_role)
      or (
        (select public.get_my_role()) = 'rider'::public.user_role
        and (storage.foldername(name))[1] = 'riders'
        and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
      )
    )
  );

create policy "Riders can upload own absence proofs"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'absence-proofs'
    and (select public.get_my_role()) = 'rider'::public.user_role
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[1] = 'riders'
    and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
    and (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and storage.filename(name) ~* '^proof\.(jpg|webp|png)$'
    and exists (
      select 1
      from public.rider_absence_requests req
      where req.id::text = (storage.foldername(name))[3]
        and req.rider_id = (select public.get_my_rider_id())
    )
  );

create policy "Riders can replace own absence proofs"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'absence-proofs'
    and (select public.get_my_role()) = 'rider'::public.user_role
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[1] = 'riders'
    and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
  )
  with check (
    bucket_id = 'absence-proofs'
    and (select public.get_my_role()) = 'rider'::public.user_role
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[1] = 'riders'
    and (storage.foldername(name))[2] = (select public.get_my_rider_id())::text
    and (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and storage.filename(name) ~* '^proof\.(jpg|webp|png)$'
    and exists (
      select 1
      from public.rider_absence_requests req
      where req.id::text = (storage.foldername(name))[3]
        and req.rider_id = (select public.get_my_rider_id())
    )
  );

create or replace function public.attach_my_absence_request_proof(
  p_request_id uuid,
  p_storage_path text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_rider_id uuid;
  expected_pattern text;
begin
  if actor_id is null or (select public.get_my_role()) <> 'rider'::public.user_role then
    raise exception 'UNAUTHORIZED: Only active Riders can attach absence request proof.' using errcode = '42501';
  end if;

  actor_rider_id := public.get_my_rider_id();
  if actor_rider_id is null then
    raise exception 'RIDER_PROFILE_NOT_FOUND: No linked Rider profile found for session.' using errcode = '23503';
  end if;

  if p_request_id is null then
    raise exception 'REQUEST_ID_REQUIRED: Request ID is required.' using errcode = '22004';
  end if;

  expected_pattern := '^riders/' || actor_rider_id::text || '/' || p_request_id::text || '/proof\.(jpg|webp|png)$';
  if p_storage_path is null or p_storage_path !~* expected_pattern then
    raise exception 'INVALID_PROOF_PATH: Storage path does not match the caller request record.' using errcode = '23514';
  end if;

  update public.rider_absence_requests
  set proof_image_path = p_storage_path,
      revision = revision + 1,
      updated_by = actor_id
  where id = p_request_id
    and rider_id = actor_rider_id
    and status = 'pending'::public.rider_absence_request_status;

  return found;
end;
$$;

revoke all on function public.attach_my_absence_request_proof(uuid, text) from public, anon;
grant execute on function public.attach_my_absence_request_proof(uuid, text) to authenticated;

create or replace function public.get_rider_absence_request_detail(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  actor_role public.user_role := (select public.get_my_role());
  actor_rider_id uuid := (select public.get_my_rider_id());
  request_row public.rider_absence_requests%rowtype;
  audit_rows jsonb;
begin
  if actor_id is null
     or actor_role not in (
       'admin'::public.user_role,
       'hr'::public.user_role,
       'rider'::public.user_role
     )
     or (actor_role = 'rider'::public.user_role and actor_rider_id is null) then
    raise exception 'You are not authorized to read this Leave & Absence request.' using errcode = '42501';
  end if;

  select request.* into request_row
  from public.rider_absence_requests request
  where request.id = p_request_id;

  if not found then
    if actor_role = 'admin'::public.user_role then
      raise exception 'Leave & Absence request was not found.' using errcode = 'P0002';
    end if;
    raise exception 'You are not authorized to read this Leave & Absence request.' using errcode = '42501';
  end if;

  if actor_role = 'admin'::public.user_role then
    null;
  elsif actor_role = 'hr'::public.user_role and private.user_can_access_hub(request_row.hub_id) then
    null;
  elsif actor_role = 'rider'::public.user_role
        and request_row.rider_id = actor_rider_id
        and request_row.submitted_by = actor_id then
    null;
  else
    raise exception 'You are not authorized to read this Leave & Absence request.' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', audit.id,
        'request_id', audit.request_id,
        'rider_id', audit.rider_id,
        'hub_id', audit.hub_id,
        'revision', audit.revision,
        'action', audit.action,
        'actor_id', audit.actor_id,
        'actor_name', actor.full_name,
        'reason', audit.reason,
        'old_values', audit.old_values,
        'new_values', audit.new_values,
        'created_at', audit.created_at
      ) order by audit.revision
    ),
    '[]'::jsonb
  ) into audit_rows
  from public.rider_absence_request_audit_events audit
  left join public.users actor on actor.id = audit.actor_id
  where audit.request_id = request_row.id;

  return jsonb_build_object(
    'request', jsonb_build_object(
      'id', request_row.id,
      'rider_id', request_row.rider_id,
      'request_kind', request_row.request_kind,
      'start_date', request_row.start_date,
      'end_date', request_row.end_date,
      'hub_id', request_row.hub_id,
      'reason', request_row.reason,
      'proof_image_path', request_row.proof_image_path,
      'submitted_by', request_row.submitted_by,
      'submitted_at', request_row.submitted_at,
      'status', request_row.status,
      'revision', request_row.revision,
      'reviewed_by', request_row.reviewed_by,
      'reviewed_at', request_row.reviewed_at,
      'review_reason', request_row.review_reason,
      'withdrawn_by', request_row.withdrawn_by,
      'withdrawn_at', request_row.withdrawn_at,
      'withdrawal_reason', request_row.withdrawal_reason,
      'cancelled_by', request_row.cancelled_by,
      'cancelled_at', request_row.cancelled_at,
      'cancellation_reason', request_row.cancellation_reason,
      'created_at', request_row.created_at,
      'updated_at', request_row.updated_at,
      'updated_by', request_row.updated_by
    ),
    'audit', audit_rows
  );
end;
$$;

revoke all on function public.get_rider_absence_request_detail(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_rider_absence_request_detail(uuid)
  to authenticated;
