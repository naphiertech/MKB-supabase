-- Harden Per-User Module Access Control across remaining module tables,
-- cross-module read seams, and SECURITY DEFINER RPC write paths.

-- 1. Update cross-module SELECT guards so shared read data works safely
DROP POLICY IF EXISTS module_attendance_select_guard ON public.attendance_logs;
CREATE POLICY module_attendance_select_guard ON public.attendance_logs
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'dashboard','attendance','leave_absence','reports','payroll',
      'computation','rider_assignments','monitoring','payroll_adjustments',
      'rider_scheduling'
    ])
  );

DROP POLICY IF EXISTS module_rider_schedules_select_guard ON public.rider_schedules;
CREATE POLICY module_rider_schedules_select_guard ON public.rider_schedules
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'rider_scheduling','attendance','dashboard','leave_absence','rider_assignments'
    ])
  );

DROP POLICY IF EXISTS module_zones_select_guard ON public.zones;
CREATE POLICY module_zones_select_guard ON public.zones
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'dashboard','monitoring','geofence','hubs','attendance','users',
      'rider_assignments','rider_scheduling','leave_absence','fms_import',
      'daily_parcels','parcel_history','payroll','computation',
      'payroll_adjustments','payroll_history','reports',
      'attendance_policy','parcel_rates','reviews','audit_logs'
    ])
  );

DROP POLICY IF EXISTS module_activity_logs_select_guard ON public.activity_logs;
CREATE POLICY module_activity_logs_select_guard ON public.activity_logs
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'audit_logs','dashboard','monitoring','payroll','computation'
    ])
  );

-- 2. Restrictive module RLS policies on the 15 previously unguarded module tables
-- rider_assignments
DROP POLICY IF EXISTS module_rider_assignments_select_guard ON public.rider_assignments;
CREATE POLICY module_rider_assignments_select_guard ON public.rider_assignments
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'rider_assignments','dashboard','attendance','leave_absence',
      'monitoring','users','reports','payroll','computation','payroll_adjustments'
    ])
  );
DROP POLICY IF EXISTS module_rider_assignments_insert_guard ON public.rider_assignments;
CREATE POLICY module_rider_assignments_insert_guard ON public.rider_assignments
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['rider_assignments','users']));
DROP POLICY IF EXISTS module_rider_assignments_update_guard ON public.rider_assignments;
CREATE POLICY module_rider_assignments_update_guard ON public.rider_assignments
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['rider_assignments','users']))
  WITH CHECK (private.user_has_any_module(ARRAY['rider_assignments','users']));
DROP POLICY IF EXISTS module_rider_assignments_delete_guard ON public.rider_assignments;
CREATE POLICY module_rider_assignments_delete_guard ON public.rider_assignments
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['rider_assignments','users']));

-- rider_absence_requests
DROP POLICY IF EXISTS module_rider_absence_requests_select_guard ON public.rider_absence_requests;
CREATE POLICY module_rider_absence_requests_select_guard ON public.rider_absence_requests
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'leave_absence','dashboard','attendance','payroll_adjustments','reports'
    ])
  );
DROP POLICY IF EXISTS module_rider_absence_requests_insert_guard ON public.rider_absence_requests;
CREATE POLICY module_rider_absence_requests_insert_guard ON public.rider_absence_requests
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['leave_absence']));
DROP POLICY IF EXISTS module_rider_absence_requests_update_guard ON public.rider_absence_requests;
CREATE POLICY module_rider_absence_requests_update_guard ON public.rider_absence_requests
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['leave_absence']))
  WITH CHECK (private.user_has_any_module(ARRAY['leave_absence']));
DROP POLICY IF EXISTS module_rider_absence_requests_delete_guard ON public.rider_absence_requests;
CREATE POLICY module_rider_absence_requests_delete_guard ON public.rider_absence_requests
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['leave_absence']));

-- rider_absence_financial_consequences
DROP POLICY IF EXISTS module_rider_absence_consequences_select_guard ON public.rider_absence_financial_consequences;
CREATE POLICY module_rider_absence_consequences_select_guard ON public.rider_absence_financial_consequences
  AS RESTRICTIVE FOR SELECT
  USING (
    private.user_has_any_module(ARRAY[
      'leave_absence','payroll_adjustments','payroll','computation','payroll_history','reports'
    ])
  );
DROP POLICY IF EXISTS module_rider_absence_consequences_insert_guard ON public.rider_absence_financial_consequences;
CREATE POLICY module_rider_absence_consequences_insert_guard ON public.rider_absence_financial_consequences
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['leave_absence','payroll_adjustments']));
DROP POLICY IF EXISTS module_rider_absence_consequences_update_guard ON public.rider_absence_financial_consequences;
CREATE POLICY module_rider_absence_consequences_update_guard ON public.rider_absence_financial_consequences
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['leave_absence','payroll_adjustments']))
  WITH CHECK (private.user_has_any_module(ARRAY['leave_absence','payroll_adjustments']));
DROP POLICY IF EXISTS module_rider_absence_consequences_delete_guard ON public.rider_absence_financial_consequences;
CREATE POLICY module_rider_absence_consequences_delete_guard ON public.rider_absence_financial_consequences
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['leave_absence','payroll_adjustments']));

-- fms_import_batches
DROP POLICY IF EXISTS module_fms_import_batches_select_guard ON public.fms_import_batches;
CREATE POLICY module_fms_import_batches_select_guard ON public.fms_import_batches
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['fms_import','daily_parcels','parcel_history','reports']));
DROP POLICY IF EXISTS module_fms_import_batches_insert_guard ON public.fms_import_batches;
CREATE POLICY module_fms_import_batches_insert_guard ON public.fms_import_batches
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['fms_import']));
DROP POLICY IF EXISTS module_fms_import_batches_update_guard ON public.fms_import_batches;
CREATE POLICY module_fms_import_batches_update_guard ON public.fms_import_batches
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['fms_import']))
  WITH CHECK (private.user_has_any_module(ARRAY['fms_import']));
DROP POLICY IF EXISTS module_fms_import_batches_delete_guard ON public.fms_import_batches;
CREATE POLICY module_fms_import_batches_delete_guard ON public.fms_import_batches
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['fms_import']));

-- fms_daily_rider_observations
DROP POLICY IF EXISTS module_fms_observations_select_guard ON public.fms_daily_rider_observations;
CREATE POLICY module_fms_observations_select_guard ON public.fms_daily_rider_observations
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['fms_import','daily_parcels','parcel_history','reports']));
DROP POLICY IF EXISTS module_fms_observations_insert_guard ON public.fms_daily_rider_observations;
CREATE POLICY module_fms_observations_insert_guard ON public.fms_daily_rider_observations
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['fms_import']));
DROP POLICY IF EXISTS module_fms_observations_update_guard ON public.fms_daily_rider_observations;
CREATE POLICY module_fms_observations_update_guard ON public.fms_daily_rider_observations
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['fms_import']))
  WITH CHECK (private.user_has_any_module(ARRAY['fms_import']));
DROP POLICY IF EXISTS module_fms_observations_delete_guard ON public.fms_daily_rider_observations;
CREATE POLICY module_fms_observations_delete_guard ON public.fms_daily_rider_observations
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['fms_import']));

-- external_rider_mappings
DROP POLICY IF EXISTS module_external_rider_mappings_select_guard ON public.external_rider_mappings;
CREATE POLICY module_external_rider_mappings_select_guard ON public.external_rider_mappings
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['fms_import','daily_parcels','parcel_history','reports']));
DROP POLICY IF EXISTS module_external_rider_mappings_insert_guard ON public.external_rider_mappings;
CREATE POLICY module_external_rider_mappings_insert_guard ON public.external_rider_mappings
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['fms_import']));
DROP POLICY IF EXISTS module_external_rider_mappings_update_guard ON public.external_rider_mappings;
CREATE POLICY module_external_rider_mappings_update_guard ON public.external_rider_mappings
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['fms_import']))
  WITH CHECK (private.user_has_any_module(ARRAY['fms_import']));
DROP POLICY IF EXISTS module_external_rider_mappings_delete_guard ON public.external_rider_mappings;
CREATE POLICY module_external_rider_mappings_delete_guard ON public.external_rider_mappings
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['fms_import']));

-- parcel_correction_requests
DROP POLICY IF EXISTS module_parcel_corrections_select_guard ON public.parcel_correction_requests;
CREATE POLICY module_parcel_corrections_select_guard ON public.parcel_correction_requests
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['daily_parcels','parcel_history','fms_import','payroll','computation','reports']));
DROP POLICY IF EXISTS module_parcel_corrections_insert_guard ON public.parcel_correction_requests;
CREATE POLICY module_parcel_corrections_insert_guard ON public.parcel_correction_requests
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['daily_parcels','parcel_history','fms_import']));
DROP POLICY IF EXISTS module_parcel_corrections_update_guard ON public.parcel_correction_requests;
CREATE POLICY module_parcel_corrections_update_guard ON public.parcel_correction_requests
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['daily_parcels','parcel_history','fms_import']))
  WITH CHECK (private.user_has_any_module(ARRAY['daily_parcels','parcel_history','fms_import']));
DROP POLICY IF EXISTS module_parcel_corrections_delete_guard ON public.parcel_correction_requests;
CREATE POLICY module_parcel_corrections_delete_guard ON public.parcel_correction_requests
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['daily_parcels','parcel_history','fms_import']));

-- payroll_deduction_obligations
DROP POLICY IF EXISTS module_payroll_obligations_select_guard ON public.payroll_deduction_obligations;
CREATE POLICY module_payroll_obligations_select_guard ON public.payroll_deduction_obligations
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','payroll_history','leave_absence','reports','dashboard']));
DROP POLICY IF EXISTS module_payroll_obligations_insert_guard ON public.payroll_deduction_obligations;
CREATE POLICY module_payroll_obligations_insert_guard ON public.payroll_deduction_obligations
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_obligations_update_guard ON public.payroll_deduction_obligations;
CREATE POLICY module_payroll_obligations_update_guard ON public.payroll_deduction_obligations
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']))
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_obligations_delete_guard ON public.payroll_deduction_obligations;
CREATE POLICY module_payroll_obligations_delete_guard ON public.payroll_deduction_obligations
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));

-- payroll_deduction_allocations
DROP POLICY IF EXISTS module_payroll_allocations_select_guard ON public.payroll_deduction_allocations;
CREATE POLICY module_payroll_allocations_select_guard ON public.payroll_deduction_allocations
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','payroll_history','leave_absence','reports','dashboard']));
DROP POLICY IF EXISTS module_payroll_allocations_insert_guard ON public.payroll_deduction_allocations;
CREATE POLICY module_payroll_allocations_insert_guard ON public.payroll_deduction_allocations
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_allocations_update_guard ON public.payroll_deduction_allocations;
CREATE POLICY module_payroll_allocations_update_guard ON public.payroll_deduction_allocations
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']))
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_allocations_delete_guard ON public.payroll_deduction_allocations;
CREATE POLICY module_payroll_allocations_delete_guard ON public.payroll_deduction_allocations
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));

-- payroll_earning_adjustments
DROP POLICY IF EXISTS module_payroll_earnings_select_guard ON public.payroll_earning_adjustments;
CREATE POLICY module_payroll_earnings_select_guard ON public.payroll_earning_adjustments
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','payroll_history','leave_absence','reports','dashboard']));
DROP POLICY IF EXISTS module_payroll_earnings_insert_guard ON public.payroll_earning_adjustments;
CREATE POLICY module_payroll_earnings_insert_guard ON public.payroll_earning_adjustments
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_earnings_update_guard ON public.payroll_earning_adjustments;
CREATE POLICY module_payroll_earnings_update_guard ON public.payroll_earning_adjustments
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']))
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_earnings_delete_guard ON public.payroll_earning_adjustments;
CREATE POLICY module_payroll_earnings_delete_guard ON public.payroll_earning_adjustments
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));

-- payroll_adjustment_definitions
DROP POLICY IF EXISTS module_payroll_definitions_select_guard ON public.payroll_adjustment_definitions;
CREATE POLICY module_payroll_definitions_select_guard ON public.payroll_adjustment_definitions
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','payroll_history','leave_absence','reports','dashboard']));
DROP POLICY IF EXISTS module_payroll_definitions_insert_guard ON public.payroll_adjustment_definitions;
CREATE POLICY module_payroll_definitions_insert_guard ON public.payroll_adjustment_definitions
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_definitions_update_guard ON public.payroll_adjustment_definitions;
CREATE POLICY module_payroll_definitions_update_guard ON public.payroll_adjustment_definitions
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']))
  WITH CHECK (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));
DROP POLICY IF EXISTS module_payroll_definitions_delete_guard ON public.payroll_adjustment_definitions;
CREATE POLICY module_payroll_definitions_delete_guard ON public.payroll_adjustment_definitions
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['payroll_adjustments','payroll','computation','leave_absence']));

-- payroll_delivery_lines
DROP POLICY IF EXISTS module_payroll_delivery_lines_select_guard ON public.payroll_delivery_lines;
CREATE POLICY module_payroll_delivery_lines_select_guard ON public.payroll_delivery_lines
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['payroll','computation','payroll_history','payroll_adjustments','reports','dashboard']));
DROP POLICY IF EXISTS module_payroll_delivery_lines_insert_guard ON public.payroll_delivery_lines;
CREATE POLICY module_payroll_delivery_lines_insert_guard ON public.payroll_delivery_lines
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['payroll','computation','daily_parcels','fms_import','parcel_history']));
DROP POLICY IF EXISTS module_payroll_delivery_lines_update_guard ON public.payroll_delivery_lines;
CREATE POLICY module_payroll_delivery_lines_update_guard ON public.payroll_delivery_lines
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['payroll','computation','daily_parcels','fms_import','parcel_history']))
  WITH CHECK (private.user_has_any_module(ARRAY['payroll','computation','daily_parcels','fms_import','parcel_history']));
DROP POLICY IF EXISTS module_payroll_delivery_lines_delete_guard ON public.payroll_delivery_lines;
CREATE POLICY module_payroll_delivery_lines_delete_guard ON public.payroll_delivery_lines
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['payroll','computation','daily_parcels','fms_import','parcel_history']));

-- rider_locations
DROP POLICY IF EXISTS module_rider_locations_select_guard ON public.rider_locations;
CREATE POLICY module_rider_locations_select_guard ON public.rider_locations
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['monitoring','dashboard','geofence','attendance','reports']));
DROP POLICY IF EXISTS module_rider_locations_insert_guard ON public.rider_locations;
CREATE POLICY module_rider_locations_insert_guard ON public.rider_locations
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['monitoring','geofence']));
DROP POLICY IF EXISTS module_rider_locations_update_guard ON public.rider_locations;
CREATE POLICY module_rider_locations_update_guard ON public.rider_locations
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['monitoring','geofence']))
  WITH CHECK (private.user_has_any_module(ARRAY['monitoring','geofence']));
DROP POLICY IF EXISTS module_rider_locations_delete_guard ON public.rider_locations;
CREATE POLICY module_rider_locations_delete_guard ON public.rider_locations
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['monitoring','geofence']));

-- violations
DROP POLICY IF EXISTS module_violations_select_guard ON public.violations;
CREATE POLICY module_violations_select_guard ON public.violations
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['monitoring','dashboard','geofence','attendance','reports']));
DROP POLICY IF EXISTS module_violations_insert_guard ON public.violations;
CREATE POLICY module_violations_insert_guard ON public.violations
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['monitoring','geofence']));
DROP POLICY IF EXISTS module_violations_update_guard ON public.violations;
CREATE POLICY module_violations_update_guard ON public.violations
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['monitoring','geofence']))
  WITH CHECK (private.user_has_any_module(ARRAY['monitoring','geofence']));
DROP POLICY IF EXISTS module_violations_delete_guard ON public.violations;
CREATE POLICY module_violations_delete_guard ON public.violations
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['monitoring','geofence']));

-- rider_documents
DROP POLICY IF EXISTS module_rider_documents_select_guard ON public.rider_documents;
CREATE POLICY module_rider_documents_select_guard ON public.rider_documents
  AS RESTRICTIVE FOR SELECT
  USING (private.user_has_any_module(ARRAY['users','rider_assignments','attendance','leave_absence']));
DROP POLICY IF EXISTS module_rider_documents_insert_guard ON public.rider_documents;
CREATE POLICY module_rider_documents_insert_guard ON public.rider_documents
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (private.user_has_any_module(ARRAY['users']));
DROP POLICY IF EXISTS module_rider_documents_update_guard ON public.rider_documents;
CREATE POLICY module_rider_documents_update_guard ON public.rider_documents
  AS RESTRICTIVE FOR UPDATE
  USING (private.user_has_any_module(ARRAY['users']))
  WITH CHECK (private.user_has_any_module(ARRAY['users']));
DROP POLICY IF EXISTS module_rider_documents_delete_guard ON public.rider_documents;
CREATE POLICY module_rider_documents_delete_guard ON public.rider_documents
  AS RESTRICTIVE FOR DELETE
  USING (private.user_has_any_module(ARRAY['users']));

-- 3. Trigger-based write enforcement so SECURITY DEFINER RPCs cannot bypass module allowlists
CREATE OR REPLACE FUNCTION private.enforce_table_module_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NOT private.user_has_any_module(TG_ARGV::text[]) THEN
      RAISE EXCEPTION 'Module access denied for this operation.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_table_module_write() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_enforce_module_write_payroll_records ON public.payroll_records;
CREATE TRIGGER trg_enforce_module_write_payroll_records
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_records
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('payroll','computation','payroll_adjustments','daily_parcels','fms_import','parcel_history');

DROP TRIGGER IF EXISTS trg_enforce_module_write_payroll_obligations ON public.payroll_deduction_obligations;
CREATE TRIGGER trg_enforce_module_write_payroll_obligations
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_deduction_obligations
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('payroll_adjustments','payroll','computation','leave_absence');

DROP TRIGGER IF EXISTS trg_enforce_module_write_payroll_allocations ON public.payroll_deduction_allocations;
CREATE TRIGGER trg_enforce_module_write_payroll_allocations
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_deduction_allocations
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('payroll_adjustments','payroll','computation','leave_absence');

DROP TRIGGER IF EXISTS trg_enforce_module_write_payroll_earnings ON public.payroll_earning_adjustments;
CREATE TRIGGER trg_enforce_module_write_payroll_earnings
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_earning_adjustments
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('payroll_adjustments','payroll','computation','leave_absence');

DROP TRIGGER IF EXISTS trg_enforce_module_write_payroll_definitions ON public.payroll_adjustment_definitions;
CREATE TRIGGER trg_enforce_module_write_payroll_definitions
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_adjustment_definitions
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('payroll_adjustments','payroll','computation','leave_absence');

DROP TRIGGER IF EXISTS trg_enforce_module_write_parcel_logs ON public.parcel_logs;
CREATE TRIGGER trg_enforce_module_write_parcel_logs
  BEFORE INSERT OR UPDATE OR DELETE ON public.parcel_logs
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('daily_parcels','fms_import','parcel_history');

DROP TRIGGER IF EXISTS trg_enforce_module_write_parcel_corrections ON public.parcel_correction_requests;
CREATE TRIGGER trg_enforce_module_write_parcel_corrections
  BEFORE INSERT OR UPDATE OR DELETE ON public.parcel_correction_requests
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('daily_parcels','fms_import','parcel_history');

DROP TRIGGER IF EXISTS trg_enforce_module_write_fms_batches ON public.fms_import_batches;
CREATE TRIGGER trg_enforce_module_write_fms_batches
  BEFORE INSERT OR UPDATE OR DELETE ON public.fms_import_batches
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('fms_import');

DROP TRIGGER IF EXISTS trg_enforce_module_write_fms_observations ON public.fms_daily_rider_observations;
CREATE TRIGGER trg_enforce_module_write_fms_observations
  BEFORE INSERT OR UPDATE OR DELETE ON public.fms_daily_rider_observations
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('fms_import');

DROP TRIGGER IF EXISTS trg_enforce_module_write_attendance_logs ON public.attendance_logs;
CREATE TRIGGER trg_enforce_module_write_attendance_logs
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_logs
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('attendance','leave_absence');

DROP TRIGGER IF EXISTS trg_enforce_module_write_attendance_policy ON public.attendance_policy_configurations;
CREATE TRIGGER trg_enforce_module_write_attendance_policy
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_policy_configurations
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('attendance_policy');

DROP TRIGGER IF EXISTS trg_enforce_module_write_parcel_rates ON public.parcel_rate_configurations;
CREATE TRIGGER trg_enforce_module_write_parcel_rates
  BEFORE INSERT OR UPDATE OR DELETE ON public.parcel_rate_configurations
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('parcel_rates');

DROP TRIGGER IF EXISTS trg_enforce_module_write_rider_schedules ON public.rider_schedules;
CREATE TRIGGER trg_enforce_module_write_rider_schedules
  BEFORE INSERT OR UPDATE OR DELETE ON public.rider_schedules
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('rider_scheduling');

DROP TRIGGER IF EXISTS trg_enforce_module_write_rider_assignments ON public.rider_assignments;
CREATE TRIGGER trg_enforce_module_write_rider_assignments
  BEFORE INSERT OR UPDATE OR DELETE ON public.rider_assignments
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('rider_assignments','users');

DROP TRIGGER IF EXISTS trg_enforce_module_write_rider_absence_requests ON public.rider_absence_requests;
CREATE TRIGGER trg_enforce_module_write_rider_absence_requests
  BEFORE INSERT OR UPDATE OR DELETE ON public.rider_absence_requests
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('leave_absence');

DROP TRIGGER IF EXISTS trg_enforce_module_write_rider_absence_consequences ON public.rider_absence_financial_consequences;
CREATE TRIGGER trg_enforce_module_write_rider_absence_consequences
  BEFORE INSERT OR UPDATE OR DELETE ON public.rider_absence_financial_consequences
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('leave_absence','payroll_adjustments');

DROP TRIGGER IF EXISTS trg_enforce_module_write_hubs ON public.hubs;
CREATE TRIGGER trg_enforce_module_write_hubs
  BEFORE INSERT OR UPDATE OR DELETE ON public.hubs
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('hubs');

DROP TRIGGER IF EXISTS trg_enforce_module_write_zones ON public.zones;
CREATE TRIGGER trg_enforce_module_write_zones
  BEFORE INSERT OR UPDATE OR DELETE ON public.zones
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('geofence','hubs');

DROP TRIGGER IF EXISTS trg_enforce_module_write_reviews ON public.reviews;
CREATE TRIGGER trg_enforce_module_write_reviews
  BEFORE INSERT OR UPDATE OR DELETE ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('reviews');

DROP TRIGGER IF EXISTS trg_enforce_module_write_riders ON public.riders;
CREATE TRIGGER trg_enforce_module_write_riders
  BEFORE INSERT OR UPDATE OR DELETE ON public.riders
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_table_module_write('users','rider_assignments');
