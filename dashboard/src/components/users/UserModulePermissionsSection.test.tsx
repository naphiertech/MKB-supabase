// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { UserModulePermissionsSection } from './UserModulePermissionsSection';
import { UserForm } from './UserForm';
import type { PageKey } from '../common/sidebar/sidebarNavigation';
import type { Hub } from '../../services/hubs/hubService';
import type { Zone } from '../../services/types';

const authMocks = vi.hoisted(() => ({
  session: { id: 'main-admin-1', role: 'admin', isMainAdmin: true } as {
    id: string;
    role: string;
    isMainAdmin?: boolean;
  },
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ session: authMocks.session }),
}));

vi.mock('../../context/HubContext', () => ({
  useHub: () => ({ selectedHubId: null, canSelectAll: true }),
}));

vi.mock('../../services/users/userService', () => ({
  checkEmployeeDuplicates: vi.fn().mockResolvedValue({ hasDuplicate: false }),
}));

vi.mock('../../hooks/useToast', () => ({
  pushToast: vi.fn(),
}));

const mockHubs: Hub[] = [
  { id: 'hub-ayala', name: 'Ayala Hub', active: true, description: null, latitude: null, longitude: null, attendanceRadiusM: null, createdAt: '', updatedAt: '' },
];

const mockZones: Zone[] = [];

describe('UserModulePermissionsSection and UserForm pre-save review', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    authMocks.session = { id: 'main-admin-1', role: 'admin', isMainAdmin: true };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  function ControlledHarness({ initial = ['dashboard', 'monitoring', 'geofence'] as PageKey[] }) {
    const [modules, setModules] = useState<PageKey[]>(initial);
    return (
      <UserModulePermissionsSection
        role="admin"
        selectedModules={modules}
        onChange={setModules}
        userName="Ayala Admin"
        hubAccessScope="assigned"
        hubNames={['Ayala Hub']}
      />
    );
  }

  it('updates live sidebar and dashboard preview when toggling modules', () => {
    act(() => {
      root.render(<ControlledHarness />);
    });

    const preview = container.querySelector('[data-testid="module-permissions-live-preview"]')!;
    const previewSidebar = preview.querySelector('aside[aria-label="Preview sidebar navigation"]')!;

    expect(preview.textContent).toContain('Ayala Hub');
    expect(previewSidebar.textContent).toContain('Live Monitoring');
    expect(previewSidebar.textContent).toContain('Geofence & Zones');
    expect(previewSidebar.textContent).not.toContain('Payroll Approvals');

    const geofenceSwitch = container.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Geofence & Zones module access"]')!;
    expect(geofenceSwitch.getAttribute('aria-checked')).toBe('true');

    act(() => {
      geofenceSwitch.click();
    });

    expect(geofenceSwitch.getAttribute('aria-checked')).toBe('false');
    expect(previewSidebar.textContent).not.toContain('Geofence & Zones');
    expect(previewSidebar.textContent).toContain('Live Monitoring');
    expect(preview.textContent).toContain('Hidden from User');
  });

  it('supports presets and redirects preview landing view when Dashboard is disabled', () => {
    act(() => {
      root.render(<ControlledHarness initial={['dashboard', 'monitoring']} />);
    });

    const hrPayrollPreset = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'HR & Payroll',
    )!;
    act(() => {
      hrPayrollPreset.click();
    });

    const preview = container.querySelector('[data-testid="module-permissions-live-preview"]')!;
    const previewSidebar = preview.querySelector('aside[aria-label="Preview sidebar navigation"]')!;
    expect(previewSidebar.textContent).toContain('Payroll Approvals');
    expect(previewSidebar.textContent).not.toContain('Live Monitoring');

    const dashboardSwitch = container.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Dashboard module access"]')!;
    act(() => {
      dashboardSwitch.click();
    });

    expect(preview.textContent).toContain('Dashboard Hidden');
  });

  it('locks switches and keeps full access when target is Main Admin', () => {
    act(() => {
      root.render(
        <UserModulePermissionsSection
          role="admin"
          selectedModules={['monitoring']}
          onChange={vi.fn()}
          userName="Renata Cruz"
          hubAccessScope="global"
          hubNames={[]}
          isTargetMainAdmin
        />,
      );
    });

    expect(container.textContent).toContain('Main Admin always retains full access to all system modules.');
    const switches = Array.from(container.querySelectorAll<HTMLButtonElement>('button[role="switch"]'));
    expect(switches.length).toBeGreaterThan(0);
    expect(switches.every((sw) => sw.disabled && sw.getAttribute('aria-checked') === 'true')).toBe(true);
  });

  it('requires pre-save permission review in UserForm and submits filtered modules', async () => {
    const onSaved = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    act(() => {
      root.render(
        <UserForm
          zones={mockZones}
          hubs={mockHubs}
          onClose={onClose}
          onSaved={onSaved}
        />,
      );
    });

    // No max-w-* allowed inside .dashboard-page (UserForm.layout.test invariant)
    expect(container.querySelector('.dashboard-page [class*="max-w-"]')).toBeNull();

    // Fill required fields
    const setInput = (placeholder: string, value: string) => {
      const input = container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };

    setInput('e.g. Juan', 'Ayala');
    setInput('e.g. dela Cruz', 'Supervisor');
    setInput('name@gmail.com', 'ayala.admin@gmail.com');
    setInput('09123456789', '09171234567');
    setInput('Min. 8 characters', 'StrongPass!123');

    const empType = container.querySelector<HTMLSelectElement>('select:has(option[value="full-time"])')!;
    act(() => {
      empType.value = 'full-time';
      empType.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const hireDate = container.querySelector<HTMLInputElement>('input[type="date"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(hireDate, '2026-12-01');
      hireDate.dispatchEvent(new Event('input', { bubbles: true }));
      hireDate.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Advance to Step 2 (Module Access & Live Preview)
    const nextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Next: Module Access'),
    )!;
    expect(nextBtn).toBeDefined();
    act(() => {
      nextBtn.click();
    });

    // No max-w-* allowed inside .dashboard-page on Step 2 either (UserForm.layout.test invariant)
    expect(container.querySelector('.dashboard-page [class*="max-w-"]')).toBeNull();

    // Disable Payroll Approvals module
    const payrollSwitch = container.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Payroll Approvals module access"]')!;
    act(() => {
      payrollSwitch.click();
    });

    // Click Create User -> should open Review Module Permissions modal first, NOT call onSaved yet
    const createBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Create User'))!;
    await act(async () => {
      createBtn.click();
    });

    expect(onSaved).not.toHaveBeenCalled();
    const reviewModal = container.querySelector('[role="dialog"][aria-labelledby="review-module-permissions-title"]');
    expect(reviewModal).not.toBeNull();
    expect(reviewModal?.textContent).toContain('Review Module Permissions');

    // Confirm save inside review modal
    const confirmBtn = Array.from(reviewModal!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm & Create User'),
    )!;
    await act(async () => {
      confirmBtn.click();
    });

    expect(onSaved).toHaveBeenCalledTimes(1);
    const savedPayload = onSaved.mock.calls[0][0];
    expect(Array.isArray(savedPayload.allowedModules)).toBe(true);
    expect(savedPayload.allowedModules).not.toContain('payroll');
    expect(savedPayload.allowedModules).toContain('monitoring');
  });
});
