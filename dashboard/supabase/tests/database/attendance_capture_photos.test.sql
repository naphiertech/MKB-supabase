begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select pg_advisory_xact_lock(hashtext('attendance_capture_photos_test'));
select plan(12);

select is(
  (
    select jsonb_build_object(
      'public', public,
      'limit', file_size_limit,
      'mimes', allowed_mime_types
    )
    from storage.buckets
    where id = 'attendance-captures'
  ),
  jsonb_build_object(
    'public', false,
    'limit', 153600,
    'mimes', array['image/jpeg', 'image/webp']::text[]
  ),
  'attendance-captures bucket has private 150KB JPEG/WebP configuration'
);

select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_logs' and column_name = 'time_in_photo_path'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_logs' and column_name = 'time_out_photo_path'
  ),
  'attendance_logs exposes time_in_photo_path and time_out_photo_path'
);

select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'v_attendance_summary' and column_name = 'time_in_photo_path'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'v_attendance_summary' and column_name = 'time_out_photo_path'
  ),
  'v_attendance_summary exposes time_in_photo_path and time_out_photo_path'
);

select ok(
  not has_function_privilege('anon', 'public.attach_my_attendance_photo(uuid, text, text)', 'EXECUTE'),
  'anonymous callers cannot execute attach_my_attendance_photo'
);

insert into public.hubs (id, name, description, active, latitude, longitude, attendance_radius_m) values
  ('c1100000-0000-4000-8000-000000000001', 'Capture Test Hub', 'Test', true, 6.9214, 122.0790, 100);

insert into public.riders (id, hub_id, name, mkb_id, email, status) values
  ('c2100000-0000-4000-8000-000000000001', 'c1100000-0000-4000-8000-000000000001', 'Capture Rider One', 'TEST-CAP-001', 'capture-rider1@example.test', 'active'),
  ('c2100000-0000-4000-8000-000000000002', 'c1100000-0000-4000-8000-000000000001', 'Capture Rider Two', 'TEST-CAP-002', 'capture-rider2@example.test', 'active');

insert into auth.users (id, email, email_confirmed_at) values
  ('c3100000-0000-4000-8000-000000000001', 'capture-admin@example.test', clock_timestamp()),
  ('c3100000-0000-4000-8000-000000000002', 'capture-rider1@example.test', clock_timestamp()),
  ('c3100000-0000-4000-8000-000000000003', 'capture-rider2@example.test', clock_timestamp());

insert into public.users (id, full_name, email, role, rider_id, employment_status, is_main_admin) values
  ('c3100000-0000-4000-8000-000000000001', 'Capture Admin', 'capture-admin@example.test', 'admin', null, 'active', true),
  ('c3100000-0000-4000-8000-000000000002', 'Capture Rider One', 'capture-rider1@example.test', 'rider', 'c2100000-0000-4000-8000-000000000001', 'active', false),
  ('c3100000-0000-4000-8000-000000000003', 'Capture Rider Two', 'capture-rider2@example.test', 'rider', 'c2100000-0000-4000-8000-000000000002', 'active', false);

insert into public.attendance_logs (id, rider_id, hub_id, date, time_in, time_out, status, source) values
  ('c4100000-0000-4000-8000-000000000001', 'c2100000-0000-4000-8000-000000000001', 'c1100000-0000-4000-8000-000000000001', date '2026-12-15', timestamptz '2026-12-15 08:00:00+08', timestamptz '2026-12-15 17:00:00+08', 'present', 'face-scan');

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"c3100000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select lives_ok(
  $$insert into storage.objects (id, bucket_id, name, owner_id, metadata)
    values (
      'c5100000-0000-4000-8000-000000000001',
      'attendance-captures',
      'riders/c2100000-0000-4000-8000-000000000001/c4100000-0000-4000-8000-000000000001/time_in.jpg',
      'c3100000-0000-4000-8000-000000000002',
      '{"mimetype":"image/jpeg","size":18432}'::jsonb
    )$$,
  'Rider can upload own compressed Time-In photo into attendance-captures'
);

select is(
  public.attach_my_attendance_photo(
    'c4100000-0000-4000-8000-000000000001',
    'time_in',
    'riders/c2100000-0000-4000-8000-000000000001/c4100000-0000-4000-8000-000000000001/time_in.jpg'
  ),
  true,
  'Rider can attach valid Time-In capture path to own attendance log'
);

select is(
  public.attach_my_attendance_photo(
    'c4100000-0000-4000-8000-000000000001',
    'time_out',
    'riders/c2100000-0000-4000-8000-000000000001/c4100000-0000-4000-8000-000000000001/time_out.jpg'
  ),
  true,
  'Rider can attach valid Time-Out capture path to own attendance log'
);

select throws_ok(
  $$select public.attach_my_attendance_photo(
      'c4100000-0000-4000-8000-000000000001',
      'time_in',
      'riders/c2100000-0000-4000-8000-000000000002/c4100000-0000-4000-8000-000000000001/time_in.jpg'
    )$$,
  '23514',
  null,
  'Rider cannot attach capture path referencing another rider'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner_id)
    values (
      'attendance-captures',
      'riders/c2100000-0000-4000-8000-000000000002/c4100000-0000-4000-8000-000000000001/time_in.jpg',
      'c3100000-0000-4000-8000-000000000002'
    )$$,
  '42501',
  null,
  'Rider cannot upload capture photo into another rider folder'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"c3100000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select is(
  (select count(*)::bigint from storage.objects where id = 'c5100000-0000-4000-8000-000000000001'),
  1::bigint,
  'Admin can read uploaded attendance capture objects'
);

select is(
  (
    select jsonb_build_object(
      'in_path', time_in_photo_path,
      'out_path', time_out_photo_path
    )
    from public.v_attendance_summary
    where id = 'c4100000-0000-4000-8000-000000000001'
  ),
  jsonb_build_object(
    'in_path', 'riders/c2100000-0000-4000-8000-000000000001/c4100000-0000-4000-8000-000000000001/time_in.jpg',
    'out_path', 'riders/c2100000-0000-4000-8000-000000000001/c4100000-0000-4000-8000-000000000001/time_out.jpg'
  ),
  'v_attendance_summary projects time_in_photo_path and time_out_photo_path'
);

select throws_ok(
  $$select public.attach_my_attendance_photo(
      'c4100000-0000-4000-8000-000000000001',
      'time_in',
      'riders/c2100000-0000-4000-8000-000000000001/c4100000-0000-4000-8000-000000000001/time_in.jpg'
    )$$,
  '42501',
  null,
  'Non-rider Admin cannot call attach_my_attendance_photo'
);

select * from finish();
rollback;
