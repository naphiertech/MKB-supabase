import { describe, expect, it } from 'vitest';
import { PayrollStatus } from '../../types/payroll';
import { derivePayrollHistoryState, type HistoricalRecord } from './payrollHistoryModel';

function makeRecord(overrides: Partial<HistoricalRecord>): HistoricalRecord {
  return {
    id: 'rec-1',
    rider_id: 'rider-1',
    cutoff_start: '2026-10-26',
    cutoff_end: '2026-11-01',
    total_parcels: 20,
    rate_per_parcel: 12,
    gross_pay: 240,
    standard_parcels: 20,
    heavy_parcels: 0,
    standard_earnings: 240,
    heavy_earnings: 0,
    rate_configuration_id: null,
    calculation_version: 2,
    snapshot_finalized_at: '2026-11-02T00:00:00Z',
    other_earnings: 0,
    fm_pickup_count: 0,
    fm_pickup_amount: 0,
    deductions: 0,
    late_onhold: 0,
    late_remittance: 0,
    adjustment_snapshot: null,
    adjustment_snapshot_version: null,
    adjustment_source_version: 1,
    total_earnings_snapshot: 0,
    total_deductions_snapshot: 0,
    net_pay_snapshot: 240,
    notes: null,
    status: PayrollStatus.APPROVED,
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-02T10:00:00Z',
    processed_at: null,
    submitted_by: null,
    submitted_at: null,
    submitted_by_name_snapshot: null,
    submitted_by_email_snapshot: null,
    approved_by: null,
    paid_at: null,
    approved_at: null,
    approved_by_name_snapshot: null,
    approved_by_email_snapshot: null,
    rejected_by: null,
    rejected_at: null,
    rejected_by_name_snapshot: null,
    rejected_by_email_snapshot: null,
    rejection_reason: null,
    returned_by: null,
    returned_at: null,
    returned_by_name_snapshot: null,
    returned_by_email_snapshot: null,
    paid_by: null,
    paid_by_name_snapshot: null,
    paid_by_email_snapshot: null,
    riders: {
      id: 'rider-1',
      name: 'Shawn Ramos',
      mkb_id: 'MKB-1006',
      avatar_url: null,
      zone_id: 'z-1',
      zones: { name: 'Boalan' },
    },
    payroll_delivery_lines: [],
    ...overrides,
  };
}

describe('payrollHistoryModel', () => {
  const r1 = makeRecord({
    id: 'r1',
    cutoff_start: '2026-10-26',
    cutoff_end: '2026-11-01',
    total_parcels: 30,
    gross_pay: 360,
    net_pay_snapshot: 360,
    status: PayrollStatus.APPROVED,
    updated_at: '2026-11-02T10:00:00Z',
    riders: { id: 'rid1', name: 'Shawn Ramos', mkb_id: 'MKB-1006', avatar_url: null, zone_id: 'z-1', zones: { name: 'Boalan' } },
  });

  const r2 = makeRecord({
    id: 'r2',
    rider_id: 'rid2',
    cutoff_start: '2026-10-26',
    cutoff_end: '2026-11-01',
    total_parcels: 22,
    gross_pay: 215,
    net_pay_snapshot: 215,
    status: PayrollStatus.DRAFT,
    updated_at: '2026-11-03T10:00:00Z',
    riders: { id: 'rid2', name: 'James Quinones', mkb_id: 'MKB-1931', avatar_url: null, zone_id: 'z-2', zones: { name: 'Canelar' } },
  });

  const r3 = makeRecord({
    id: 'r3',
    rider_id: 'rid1',
    cutoff_start: '2026-10-12',
    cutoff_end: '2026-10-18',
    total_parcels: 25,
    gross_pay: 300,
    net_pay_snapshot: 300,
    status: PayrollStatus.PAID,
    paid_at: '2026-10-20T09:00:00Z',
    updated_at: '2026-10-20T09:00:00Z',
    riders: { id: 'rid1', name: 'Shawn Ramos', mkb_id: 'MKB-1006', avatar_url: null, zone_id: 'z-1', zones: { name: 'Boalan' } },
  });

  it('groups cutoffs, aggregates KPI totals, and computes comparison variances', () => {
    const state = derivePayrollHistoryState({
      records: [r1, r2, r3],
      filters: { search: '', statusFilter: 'all', cutoffFilter: 'all', zoneFilter: 'all' },
      compareCutoffA: '2026-10-26_2026-11-01',
      compareCutoffB: '2026-10-12_2026-10-18',
    });

    expect(state.distinctCutoffs).toHaveLength(2);
    expect(state.kpiTotals).toEqual({
      totalCutoffs: 2,
      totalRecords: 3,
      totalParcels: 77,
      totalGross: 875,
      totalNet: 875,
    });

    expect(state.cutoffGroups[0].statusCount).toEqual({ approved: 1, draft: 1 });
    expect(state.cutoffGroups[0].latestUpdate).toBe('2026-11-03T10:00:00Z');
    expect(state.cutoffGroups[1].paidAt).toBe('2026-10-20T09:00:00Z');

    expect(state.comparisonData).not.toBeNull();
    expect(state.comparisonData?.parcelsDiff).toBe(27);
    expect(state.comparisonData?.grossDiff).toBe(275);
    expect(state.comparisonData?.netDiff).toBe(275);
    expect(state.comparisonData?.ridersDiff).toBe(1);
    expect(state.comparisonData?.parcelsPct).toBe(108);
    expect(state.comparisonData?.netPct).toBe(92);
  });

  it('filters records by search, status, cutoff, and zone while preserving distinctCutoffs', () => {
    const bySearch = derivePayrollHistoryState({
      records: [r1, r2, r3],
      filters: { search: 'mkb-1931', statusFilter: 'all', cutoffFilter: 'all', zoneFilter: 'all' },
      compareCutoffA: '2026-10-26_2026-11-01',
      compareCutoffB: '2026-10-12_2026-10-18',
    });
    expect(bySearch.distinctCutoffs).toHaveLength(2);
    expect(bySearch.filteredRecords.map((r) => r.id)).toEqual(['r2']);
    expect(bySearch.comparisonData).toBeNull();

    const byZoneAndStatus = derivePayrollHistoryState({
      records: [r1, r2, r3],
      filters: { search: '', statusFilter: 'paid', cutoffFilter: '2026-10-12_2026-10-18', zoneFilter: 'z-1' },
      compareCutoffA: '2026-10-12_2026-10-18',
      compareCutoffB: '2026-10-12_2026-10-18',
    });
    expect(byZoneAndStatus.filteredRecords.map((r) => r.id)).toEqual(['r3']);
    expect(byZoneAndStatus.kpiTotals.totalNet).toBe(300);
  });
});
