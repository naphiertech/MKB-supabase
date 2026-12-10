// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetRiderPayrollMetrics = vi.fn();
const mockGetPayrollDeliveryData = vi.fn();
const mockUpdatePayrollRecordStatus = vi.fn();
const mockListPayrollAdjustmentDefinitions = vi.fn();
const mockPushToast = vi.fn();

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', status: 'active' },
  }),
}));

vi.mock('../../services/parcelService', () => ({
  getRiderPayrollMetrics: (...args: unknown[]) => mockGetRiderPayrollMetrics(...args),
  getPayrollDeliveryData: (...args: unknown[]) => mockGetPayrollDeliveryData(...args),
  updatePayrollRecordStatus: (...args: unknown[]) => mockUpdatePayrollRecordStatus(...args),
}));

vi.mock('../../services/payroll/earningsDeductionsService', () => ({
  listPayrollAdjustmentDefinitions: () => mockListPayrollAdjustmentDefinitions(),
  toPayrollAdjustmentDefinitionLike: (row: unknown) => row,
}));

vi.mock('../../services/payroll/payrollAdjustmentRecordsService', () => ({
  listPayrollDeductionAllocations: vi.fn().mockResolvedValue([]),
  listPayrollDeductionBalances: vi.fn().mockResolvedValue([]),
  listPayrollEarningAdjustments: vi.fn().mockResolvedValue([]),
  saveLegacyPayrollRecordAdjustments: vi.fn().mockResolvedValue(undefined),
  savePayrollAdjustmentPlan: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../hooks/useParcelLogsRealtimeVersion', () => ({
  useParcelLogsRealtimeVersion: () => 0,
}));

vi.mock('../../lib/avatarCache', () => ({
  getCachedAvatar: () => null,
  setCachedAvatar: vi.fn(),
  fetchRiderAvatar: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../hooks/useToast', () => ({
  pushToast: (...args: unknown[]) => mockPushToast(...args),
}));

import { PayrollDetailsModal, type PayrollRecordShape } from './PayrollDetailsModal';

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('PayrollDetailsModal attendance telemetry on non-draft records', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    vi.clearAllMocks();
    mockListPayrollAdjustmentDefinitions.mockResolvedValue([]);
    mockGetPayrollDeliveryData.mockResolvedValue({
      source: 'snapshot',
      calculationVersion: 2,
      lines: [
        {
          id: 'log-1',
          riderId: 'rider-1',
          date: '2026-12-07',
          parcels: 50,
          heavyParcels: 50,
          assignedParcels: 100,
          failedParcels: 2,
          returnedParcels: 1,
          rate: 10,
          heavyRate: 15,
          standardEarnings: 500,
          heavyEarnings: 750,
          dailyGross: 1250,
          rateConfigurationId: 'rate-1',
          calculationVersion: 2,
          source: 'snapshot',
        },
      ],
      summary: {
        delivered: 100,
        standardDelivered: 50,
        heavyDelivered: 50,
        failed: 2,
        returned: 1,
        totalHandled: 103,
        assigned: 100,
        successRate: 97.1,
        standardEarnings: 500,
        heavyEarnings: 750,
        grossDeliveryPay: 1250,
        rateConfigurationIds: ['rate-1'],
      },
    });
    mockGetRiderPayrollMetrics.mockResolvedValue({
      presentDays: 1,
      lateDays: 1,
      absentDays: 0,
      violationsCount: 0,
      attendanceLogs: [
        {
          date: '2026-12-07',
          time_in: '2026-12-07 06:53:50+00',
          time_out: '2026-12-07 07:09:31+00',
          status: 'late',
        },
      ],
      violations: [],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.style.overflow = '';
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  it('loads attendance logs for approved payroll records instead of showing No Attendance', async () => {
    const approvedRecord: PayrollRecordShape = {
      id: 'payroll-1',
      rider_id: 'rider-1',
      cutoff_start: '2026-12-07',
      cutoff_end: '2026-12-13',
      total_parcels: 100,
      rate_per_parcel: 10,
      gross_pay: 1250,
      standard_parcels: 50,
      heavy_parcels: 50,
      standard_earnings: 500,
      heavy_earnings: 750,
      status: 'approved',
      total_earnings_snapshot: 1250,
      total_deductions_snapshot: 0,
      net_pay_snapshot: 1250,
      riders: {
        id: 'rider-1',
        name: 'Naphier Awalie',
        mkb_id: 'MKB-8343',
      },
    };

    await act(async () => {
      root.render(
        <PayrollDetailsModal
          isOpen
          onClose={vi.fn()}
          record={approvedRecord}
          role="admin"
        />,
      );
    });
    await flushEffects();

    expect(mockGetRiderPayrollMetrics).toHaveBeenCalledWith(
      'rider-1',
      '2026-12-07',
      '2026-12-13',
    );

    const tableRegion = document.body.querySelector(
      '[aria-label="Payroll attendance and parcel logs"]',
    );
    expect(tableRegion).not.toBeNull();
    expect(tableRegion?.textContent).toContain('Late');
    expect(tableRegion?.textContent).not.toContain('No Attendance');
    expect(document.body.textContent).toContain('1,250.00');
  });
});
