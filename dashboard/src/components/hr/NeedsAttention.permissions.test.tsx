// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NeedsAttention } from './NeedsAttention';
import { PayrollDashboard } from '../../pages/PayrollDashboard';

const authMocks = vi.hoisted(() => ({
  session: {
    id: 'payroll-1',
    role: 'payroll',
    isMainAdmin: false,
    allowedModules: ['dashboard'],
  } as {
    id: string;
    role: 'admin' | 'hr' | 'payroll';
    isMainAdmin?: boolean;
    allowedModules?: string[] | null;
  },
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ session: authMocks.session }),
}));

vi.mock('../../services/parcelService', () => ({
  getPayrollRecords: vi.fn(async () => []),
  initializeCutoffPayrollForFleet: vi.fn(async () => undefined),
}));

vi.mock('../../lib/apiService', () => ({
  getActivityLogs: vi.fn(async () => []),
}));

vi.mock('../payroll/RiderPayrollList', () => ({
  RiderPayrollList: () => null,
}));

vi.mock('../payroll/PayrollDetailsModal', () => ({
  PayrollDetailsModal: () => null,
}));

vi.mock('../../lib/supabaseClient', () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: [], error: null })),
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        in: vi.fn(async () => ({ count: 0, error: null })),
        gte: vi.fn(() => ({
          lte: vi.fn(async () => ({ data: [], error: null })),
        })),
      })),
    })),
  },
}));

describe('Cross-module UI visibility when modules are restricted', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  it('hides restricted attendance cards in NeedsAttention when canViewAttendance is false', () => {
    act(() => {
      root.render(
        <NeedsAttention
          attendanceLogs={[]}
          violations={[]}
          canViewAttendance={false}
          canViewMonitoring={true}
          onNavigate={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('Active Violations');
    expect(container.textContent).not.toContain('Manual Entry');
    expect(container.textContent).not.toContain('Missing Time Out');
    expect(container.textContent).not.toContain('Late Arrivals');
  });

  it('returns empty when both attendance and monitoring are restricted in NeedsAttention', () => {
    act(() => {
      root.render(
        <NeedsAttention
          attendanceLogs={[]}
          violations={[]}
          canViewAttendance={false}
          canViewMonitoring={false}
          onNavigate={vi.fn()}
        />,
      );
    });

    expect(container.innerHTML).toBe('');
  });

  it('hides Continue Computation and Reports links in PayrollDashboard when disabled for account', async () => {
    authMocks.session = {
      id: 'payroll-1',
      role: 'payroll',
      isMainAdmin: false,
      allowedModules: ['dashboard'],
    };

    await act(async () => {
      root.render(<PayrollDashboard role="payroll" onNavigate={vi.fn()} />);
    });

    expect(container.textContent).not.toContain('Continue Computation');
    expect(container.textContent).not.toContain('Reports');
  });
});
