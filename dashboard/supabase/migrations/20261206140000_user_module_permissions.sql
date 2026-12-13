-- Per-User Module Access Control & Main Admin Governance
-- Adds is_main_admin and allowed_modules to public.users, protects them via trigger,
-- and enforces module-level boundaries via AS RESTRICTIVE RLS policies.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_main_admin boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allowed_modules text[] DEFAULT NULL;

-- Backfill existing active global admin(s) as Main Admin
UPDATE public.users
SET is_main_admin = true,
    allowed_modules = NULL
WHERE role = 'admin'
  AND hub_access_scope = 'global'
  AND employment_status = 'active'
  AND status = 'active';

-- Enforce valid module keys and non-empty allowlist when explicit array is stored
ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_allowed_modules_valid_chk;

ALTER TABLE public.users
  ADD CONSTRAINT users_allowed_modules_valid_chk CHECK (
    allowed_modules IS NULL
    OR (
      cardinality(allowed_modules) >= 1
      AND allowed_modules <@ ARRAY[
        'dashboard',
        'monitoring',
        'geofence',
        'hubs',
        'attendance',
        'users',
        'rider_assignments',
        'rider_scheduling',
        'leave_absence',
        'attendance_policy',
        'fms_import',
        'daily_parcels',
        'parcel_history',
        'parcel_rates',
        'payroll',
        'computation',
        'payroll_adjustments',
        'payroll_history',
        'reports',
        'reviews',
        'audit_logs'
      ]::text[]
    )
  );

-- Helpers in private schema
CREATE OR REPLACE FUNCTION private.is_main_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT u.is_main_admin
        AND u.role = 'admin'
        AND u.employment_status = 'active'
        AND u.status = 'active'
      FROM public.users u
      WHERE u.id = auth.uid()
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION private.user_has_any_module(p_modules text[])
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.user_role;
  v_is_main_admin boolean;
  v_allowed text[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN true;
  END IF;

  SELECT role, is_main_admin, allowed_modules
  INTO v_role, v_is_main_admin, v_allowed
  FROM public.users
  WHERE id = v_uid;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Riders use their dedicated portal and are governed by rider-scoped RLS.
  IF v_role = 'rider' THEN
    RETURN true;
  END IF;

  -- Main Admin always retains full access to every system module.
  IF COALESCE(v_is_main_admin, false) THEN
    RETURN true;
  END IF;

  -- NULL allowed_modules inherits full role defaults.
  IF v_allowed IS NULL THEN
    RETURN true;
  END IF;

  RETURN v_allowed && p_modules;
END;
$$;

REVOKE ALL ON FUNCTION private.is_main_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_main_admin() TO authenticated;

REVOKE ALL ON FUNCTION private.user_has_any_module(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.user_has_any_module(text[]) TO authenticated;

-- Protect is_main_admin and allowed_modules against non-Main Admin writes and last-Main-Admin lockout
CREATE OR REPLACE FUNCTION private.guard_user_module_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_main_admin = true AND NEW.role <> 'admin' THEN
    RAISE EXCEPTION 'Only admin accounts can be designated as Main Admin.' USING ERRCODE = '42501';
  END IF;

  -- Main Admin always retains full system module access.
  IF NEW.is_main_admin = true THEN
    NEW.allowed_modules := NULL;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.is_main_admin = true OR NEW.allowed_modules IS NOT NULL THEN
        IF NOT private.is_main_admin() THEN
          RAISE EXCEPTION 'Only the Main Admin can configure user module permissions.' USING ERRCODE = '42501';
        END IF;
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF (NEW.is_main_admin IS DISTINCT FROM OLD.is_main_admin)
         OR (NEW.allowed_modules IS DISTINCT FROM OLD.allowed_modules) THEN
        IF NOT private.is_main_admin() THEN
          RAISE EXCEPTION 'Only the Main Admin can modify user module permissions.' USING ERRCODE = '42501';
        END IF;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.is_main_admin = true THEN
    IF NEW.is_main_admin = false
       OR NEW.role <> 'admin'
       OR NEW.employment_status = 'archived'
       OR NEW.status = 'suspended' THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id <> OLD.id
          AND u.is_main_admin = true
          AND u.role = 'admin'
          AND u.employment_status = 'active'
          AND u.status = 'active'
      ) THEN
        RAISE EXCEPTION 'Cannot demote, suspend, or archive the last active Main Admin.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_user_module_permissions ON public.users;
CREATE TRIGGER trg_guard_user_module_permissions
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_user_module_permissions();

-- Restrictive module-level RLS policies on module-owned tables
DROP POLICY IF EXISTS module_zones_select_guard ON public.zones;
CREATE POLICY module_zones_select_guard ON public.zones
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'dashboard','monitoring','geofence','hubs','attendance','users',
      'rider_assignments','rider_scheduling','leave_absence','fms_import',
      'daily_parcels','parcel_history','payroll','computation',
      'payroll_adjustments','payroll_history','reports'
    ])
  );

DROP POLICY IF EXISTS module_zones_write_guard ON public.zones;
CREATE POLICY module_zones_write_guard ON public.zones
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['geofence']));

DROP POLICY IF EXISTS module_zones_update_guard ON public.zones;
CREATE POLICY module_zones_update_guard ON public.zones
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['geofence']))
  WITH CHECK (private.user_has_any_module(ARRAY['geofence']));

DROP POLICY IF EXISTS module_zones_delete_guard ON public.zones;
CREATE POLICY module_zones_delete_guard ON public.zones
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['geofence']));

DROP POLICY IF EXISTS module_hubs_write_guard ON public.hubs;
CREATE POLICY module_hubs_write_guard ON public.hubs
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['hubs']));

DROP POLICY IF EXISTS module_hubs_update_guard ON public.hubs;
CREATE POLICY module_hubs_update_guard ON public.hubs
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['hubs']))
  WITH CHECK (private.user_has_any_module(ARRAY['hubs']));

DROP POLICY IF EXISTS module_hubs_delete_guard ON public.hubs;
CREATE POLICY module_hubs_delete_guard ON public.hubs
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['hubs']));

DROP POLICY IF EXISTS module_attendance_select_guard ON public.attendance_logs;
CREATE POLICY module_attendance_select_guard ON public.attendance_logs
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'dashboard','attendance','leave_absence','reports','payroll',
      'computation','rider_assignments','monitoring'
    ])
  );

DROP POLICY IF EXISTS module_attendance_insert_guard ON public.attendance_logs;
CREATE POLICY module_attendance_insert_guard ON public.attendance_logs
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['attendance','leave_absence']));

DROP POLICY IF EXISTS module_attendance_update_guard ON public.attendance_logs;
CREATE POLICY module_attendance_update_guard ON public.attendance_logs
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['attendance','leave_absence']))
  WITH CHECK (private.user_has_any_module(ARRAY['attendance','leave_absence']));

DROP POLICY IF EXISTS module_attendance_delete_guard ON public.attendance_logs;
CREATE POLICY module_attendance_delete_guard ON public.attendance_logs
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['attendance','leave_absence']));

DROP POLICY IF EXISTS module_parcel_logs_select_guard ON public.parcel_logs;
CREATE POLICY module_parcel_logs_select_guard ON public.parcel_logs
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'dashboard','daily_parcels','fms_import','parcel_history',
      'payroll','computation','payroll_history','reports'
    ])
  );

DROP POLICY IF EXISTS module_parcel_logs_insert_guard ON public.parcel_logs;
CREATE POLICY module_parcel_logs_insert_guard ON public.parcel_logs
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['daily_parcels','fms_import','parcel_history']));

DROP POLICY IF EXISTS module_parcel_logs_update_guard ON public.parcel_logs;
CREATE POLICY module_parcel_logs_update_guard ON public.parcel_logs
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['daily_parcels','fms_import','parcel_history']))
  WITH CHECK (private.user_has_any_module(ARRAY['daily_parcels','fms_import','parcel_history']));

DROP POLICY IF EXISTS module_parcel_logs_delete_guard ON public.parcel_logs;
CREATE POLICY module_parcel_logs_delete_guard ON public.parcel_logs
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['daily_parcels','fms_import','parcel_history']));

DROP POLICY IF EXISTS module_payroll_records_select_guard ON public.payroll_records;
CREATE POLICY module_payroll_records_select_guard ON public.payroll_records
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'dashboard','payroll','computation','payroll_adjustments',
      'payroll_history','reports'
    ])
  );

DROP POLICY IF EXISTS module_payroll_records_insert_guard ON public.payroll_records;
CREATE POLICY module_payroll_records_insert_guard ON public.payroll_records
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['payroll','computation','payroll_adjustments']));

DROP POLICY IF EXISTS module_payroll_records_update_guard ON public.payroll_records;
CREATE POLICY module_payroll_records_update_guard ON public.payroll_records
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['payroll','computation','payroll_adjustments']))
  WITH CHECK (private.user_has_any_module(ARRAY['payroll','computation','payroll_adjustments']));

DROP POLICY IF EXISTS module_payroll_records_delete_guard ON public.payroll_records;
CREATE POLICY module_payroll_records_delete_guard ON public.payroll_records
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['payroll','computation','payroll_adjustments']));

DROP POLICY IF EXISTS module_activity_logs_select_guard ON public.activity_logs;
CREATE POLICY module_activity_logs_select_guard ON public.activity_logs
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['audit_logs','dashboard','monitoring']));

DROP POLICY IF EXISTS module_reviews_select_guard ON public.reviews;
CREATE POLICY module_reviews_select_guard ON public.reviews
  AS RESTRICTIVE FOR SELECT
  USING (
    auth.uid() IS NULL
    OR status = 'approved'
    OR private.user_has_any_module(ARRAY['reviews','dashboard'])
  );

DROP POLICY IF EXISTS module_reviews_update_guard ON public.reviews;
CREATE POLICY module_reviews_update_guard ON public.reviews
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['reviews']))
  WITH CHECK (private.user_has_any_module(ARRAY['reviews']));

DROP POLICY IF EXISTS module_reviews_delete_guard ON public.reviews;
CREATE POLICY module_reviews_delete_guard ON public.reviews
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['reviews']));

DROP POLICY IF EXISTS module_attendance_policy_insert_guard ON public.attendance_policy_configurations;
CREATE POLICY module_attendance_policy_insert_guard ON public.attendance_policy_configurations
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['attendance_policy']));

DROP POLICY IF EXISTS module_attendance_policy_update_guard ON public.attendance_policy_configurations;
CREATE POLICY module_attendance_policy_update_guard ON public.attendance_policy_configurations
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['attendance_policy']))
  WITH CHECK (private.user_has_any_module(ARRAY['attendance_policy']));

DROP POLICY IF EXISTS module_attendance_policy_delete_guard ON public.attendance_policy_configurations;
CREATE POLICY module_attendance_policy_delete_guard ON public.attendance_policy_configurations
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['attendance_policy']));

DROP POLICY IF EXISTS module_parcel_rates_insert_guard ON public.parcel_rate_configurations;
CREATE POLICY module_parcel_rates_insert_guard ON public.parcel_rate_configurations
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['parcel_rates']));

DROP POLICY IF EXISTS module_parcel_rates_update_guard ON public.parcel_rate_configurations;
CREATE POLICY module_parcel_rates_update_guard ON public.parcel_rate_configurations
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['parcel_rates']))
  WITH CHECK (private.user_has_any_module(ARRAY['parcel_rates']));

DROP POLICY IF EXISTS module_parcel_rates_delete_guard ON public.parcel_rate_configurations;
CREATE POLICY module_parcel_rates_delete_guard ON public.parcel_rate_configurations
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['parcel_rates']));

DROP POLICY IF EXISTS module_rider_schedules_select_guard ON public.rider_schedules;
CREATE POLICY module_rider_schedules_select_guard ON public.rider_schedules
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['rider_scheduling','attendance','dashboard']));

DROP POLICY IF EXISTS module_rider_schedules_insert_guard ON public.rider_schedules;
CREATE POLICY module_rider_schedules_insert_guard ON public.rider_schedules
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['rider_scheduling']));

DROP POLICY IF EXISTS module_rider_schedules_update_guard ON public.rider_schedules;
CREATE POLICY module_rider_schedules_update_guard ON public.rider_schedules
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['rider_scheduling']))
  WITH CHECK (private.user_has_any_module(ARRAY['rider_scheduling']));

DROP POLICY IF EXISTS module_rider_schedules_delete_guard ON public.rider_schedules;
CREATE POLICY module_rider_schedules_delete_guard ON public.rider_schedules
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['rider_scheduling']));

DROP POLICY IF EXISTS module_users_insert_guard ON public.users;
CREATE POLICY module_users_insert_guard ON public.users
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['users']));

DROP POLICY IF EXISTS module_users_update_guard ON public.users;
CREATE POLICY module_users_update_guard ON public.users
  AS RESTRICTIVE FOR UPDATE
  USING (id = auth.uid() OR private.user_has_any_module(ARRAY['users']))
  WITH CHECK (id = auth.uid() OR private.user_has_any_module(ARRAY['users']));

DROP POLICY IF EXISTS module_users_delete_guard ON public.users;
CREATE POLICY module_users_delete_guard ON public.users
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['users']));

