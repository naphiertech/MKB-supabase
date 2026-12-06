import type { PayrollStatus } from '../../types/payroll';
import { calculatePayrollRecordTotals } from './payrollAdjustments';
import { formatPayrollPeriod } from './payrollCalendar';

export interface HistoricalRecord {
  id: string;
  rider_id: string;
  cutoff_start: string;
  cutoff_end: string;
  total_parcels: number;
  rate_per_parcel: number;
  gross_pay: number;
  standard_parcels: number | null;
  heavy_parcels: number | null;
  standard_earnings: number | null;
  heavy_earnings: number | null;
  rate_configuration_id: string | null;
  calculation_version: number | null;
  snapshot_finalized_at: string | null;
  other_earnings: number | null;
  fm_pickup_count: number | null;
  fm_pickup_amount: number;
  deductions: number | null;
  late_onhold: number | null;
  late_remittance: number | null;
  adjustment_snapshot: unknown;
  adjustment_snapshot_version: number | null;
  adjustment_source_version: number;
  total_earnings_snapshot: number | null;
  total_deductions_snapshot: number | null;
  net_pay_snapshot: number | null;
  notes: string | null;
  status: PayrollStatus;
  created_at: string;
  updated_at: string;
  processed_at: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  submitted_by_name_snapshot: string | null;
  submitted_by_email_snapshot: string | null;
  approved_by: string | null;
  paid_at: string | null;
  approved_at: string | null;
  approved_by_name_snapshot: string | null;
  approved_by_email_snapshot: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejected_by_name_snapshot: string | null;
  rejected_by_email_snapshot: string | null;
  rejection_reason: string | null;
  returned_by: string | null;
  returned_at: string | null;
  returned_by_name_snapshot: string | null;
  returned_by_email_snapshot: string | null;
  paid_by: string | null;
  paid_by_name_snapshot: string | null;
  paid_by_email_snapshot: string | null;
  riders: {
    id: string;
    name: string;
    mkb_id: string;
    avatar_url: string | null;
    zone_id: string | null;
    zones: { name: string } | null;
  };
  submitted_user?: { full_name: string; email?: string } | null;
  approved_user?: { full_name: string; email?: string } | null;
  rejected_user?: { full_name: string; email?: string } | null;
  returned_user?: { full_name: string; email?: string } | null;
  paid_user?: { full_name: string; email?: string } | null;
  payroll_delivery_lines: Array<{
    date: string;
    standard_delivered: number;
    heavy_delivered: number;
    failed: number;
    returned: number;
    applied_standard_rate: number;
    applied_heavy_rate: number;
    standard_earnings: number;
    heavy_earnings: number;
    gross_delivery_pay: number;
    rate_configuration_id: string | null;
    calculation_version: number;
  }>;
}

export interface CutoffSummaryGroup {
  cutoffKey: string;
  cutoffStart: string;
  cutoffEnd: string;
  label: string;
  recordCount: number;
  totalParcels: number;
  totalGross: number;
  totalNet: number;
  statusCount: Record<string, number>;
  latestUpdate: string;
  paidAt: string | null;
  records: HistoricalRecord[];
}

export interface PayrollHistoryFilters {
  search: string;
  statusFilter: string;
  cutoffFilter: string;
  zoneFilter: string;
}

export interface DistinctCutoffOption {
  key: string;
  start: string;
  end: string;
  label: string;
}

export interface PayrollHistoryKpiTotals {
  totalCutoffs: number;
  totalRecords: number;
  totalParcels: number;
  totalGross: number;
  totalNet: number;
}

export interface CutoffComparisonData {
  groupA: CutoffSummaryGroup;
  groupB: CutoffSummaryGroup;
  parcelsDiff: number;
  grossDiff: number;
  netDiff: number;
  ridersDiff: number;
  parcelsPct: number;
  netPct: number;
}

export interface DerivedPayrollHistoryState {
  distinctCutoffs: DistinctCutoffOption[];
  filteredRecords: HistoricalRecord[];
  cutoffGroups: CutoffSummaryGroup[];
  kpiTotals: PayrollHistoryKpiTotals;
  comparisonData: CutoffComparisonData | null;
}

export function derivePayrollHistoryState(input: {
  records: HistoricalRecord[];
  filters: PayrollHistoryFilters;
  compareCutoffA: string;
  compareCutoffB: string;
}): DerivedPayrollHistoryState {
  const { records, filters, compareCutoffA, compareCutoffB } = input;

  const cutoffMap = new Map<string, DistinctCutoffOption>();
  for (const r of records) {
    if (!r.cutoff_start) continue;
    const key = `${r.cutoff_start}_${r.cutoff_end}`;
    if (!cutoffMap.has(key)) {
      cutoffMap.set(key, {
        key,
        start: r.cutoff_start,
        end: r.cutoff_end,
        label: formatPayrollPeriod(r.cutoff_start, r.cutoff_end),
      });
    }
  }
  const distinctCutoffs = Array.from(cutoffMap.values());

  const searchLower = filters.search.toLowerCase().trim();
  const filteredRecords = records.filter((r) => {
    const riderName = r.riders?.name || '';
    const mkbId = r.riders?.mkb_id || '';
    const cutoffStr = `${r.cutoff_start} ${r.cutoff_end}`;
    const matchesSearch =
      !searchLower
      || riderName.toLowerCase().includes(searchLower)
      || mkbId.toLowerCase().includes(searchLower)
      || cutoffStr.toLowerCase().includes(searchLower)
      || (r.status || '').toLowerCase().includes(searchLower);

    const matchesStatus =
      filters.statusFilter === 'all'
      || (r.status || '').toLowerCase() === filters.statusFilter.toLowerCase();

    const matchesCutoff =
      filters.cutoffFilter === 'all'
      || `${r.cutoff_start}_${r.cutoff_end}` === filters.cutoffFilter;

    const matchesZone =
      filters.zoneFilter === 'all'
      || r.riders?.zone_id === filters.zoneFilter;

    return matchesSearch && matchesStatus && matchesCutoff && matchesZone;
  });

  const groupMap = new Map<string, CutoffSummaryGroup>();
  let totalParcels = 0;
  let totalGross = 0;
  let totalNet = 0;

  for (const r of filteredRecords) {
    const key = `${r.cutoff_start}_${r.cutoff_end}`;
    const net = calculatePayrollRecordTotals(r).netPay;
    const gross = Number(r.gross_pay || 0);
    const parcels = Number(r.total_parcels || 0);

    totalParcels += parcels;
    totalGross += gross;
    totalNet += net;

    const existing = groupMap.get(key) || {
      cutoffKey: key,
      cutoffStart: r.cutoff_start,
      cutoffEnd: r.cutoff_end,
      label: formatPayrollPeriod(r.cutoff_start, r.cutoff_end),
      recordCount: 0,
      totalParcels: 0,
      totalGross: 0,
      totalNet: 0,
      statusCount: {},
      latestUpdate: r.updated_at,
      paidAt: r.paid_at,
      records: [],
    };

    existing.recordCount += 1;
    existing.totalParcels += parcels;
    existing.totalGross += gross;
    existing.totalNet += net;
    existing.records.push(r);

    const st = r.status || 'draft';
    existing.statusCount[st] = (existing.statusCount[st] || 0) + 1;
    if (r.paid_at && !existing.paidAt) existing.paidAt = r.paid_at;
    if (new Date(r.updated_at) > new Date(existing.latestUpdate)) {
      existing.latestUpdate = r.updated_at;
    }

    groupMap.set(key, existing);
  }

  const cutoffGroups = Array.from(groupMap.values());
  const kpiTotals: PayrollHistoryKpiTotals = {
    totalCutoffs: cutoffGroups.length,
    totalRecords: filteredRecords.length,
    totalParcels,
    totalGross,
    totalNet,
  };

  const groupA = cutoffGroups.find((g) => g.cutoffKey === compareCutoffA);
  const groupB = cutoffGroups.find((g) => g.cutoffKey === compareCutoffB);
  let comparisonData: CutoffComparisonData | null = null;

  if (groupA && groupB) {
    const parcelsDiff = groupA.totalParcels - groupB.totalParcels;
    const grossDiff = groupA.totalGross - groupB.totalGross;
    const netDiff = groupA.totalNet - groupB.totalNet;
    const ridersDiff = groupA.recordCount - groupB.recordCount;

    comparisonData = {
      groupA,
      groupB,
      parcelsDiff,
      grossDiff,
      netDiff,
      ridersDiff,
      parcelsPct: groupB.totalParcels ? Math.round((parcelsDiff / groupB.totalParcels) * 100) : 0,
      netPct: groupB.totalNet ? Math.round((netDiff / groupB.totalNet) * 100) : 0,
    };
  }

  return {
    distinctCutoffs,
    filteredRecords,
    cutoffGroups,
    kpiTotals,
    comparisonData,
  };
}
