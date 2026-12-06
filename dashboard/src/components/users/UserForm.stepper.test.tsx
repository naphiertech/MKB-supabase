// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserForm } from './UserForm';
import type { Hub } from '../../services/hubs/hubService';
import type { AppUser, Zone } from '../../services/types';

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    session: { id: 'main-admin-1', role: 'admin', isMainAdmin: true },
  }),
}));

vi.mock('../../context/HubContext', () => ({
  useHub: () => ({
    selectedHubId: null,
    canSelectAll: true,
  }),
}));

vi.mock('../../services/users/userService', () => ({
  checkEmployeeDuplicates: vi.fn().mockResolvedValue({ hasDuplicate: false }),
}));

vi.mock('../../hooks/useToast', () => ({
  pushToast: vi.fn(),
}));

const faceAiMocks = vi.hoisted(() => ({
  ensureScriptsLoaded: vi.fn().mockResolvedValue(true),
  loadFaceModels: vi.fn().mockResolvedValue(undefined),
  getFaceDescriptor: vi.fn().mockResolvedValue(null),
  getDescriptorFromUrl: vi.fn().mockResolvedValue(null),
  extractEnrollmentFaceDescriptor: vi.fn().mockResolvedValue({ status: 'no_face', descriptor: null }),
  preloadBiometrics: vi.fn().mockResolvedValue(undefined),
}));

const schedulerMocks = vi.hoisted(() => ({
  scheduleBiometricPreload: vi.fn((task: () => void) => {
    void task();
    return () => undefined;
  }),
  waitForBrowserIdle: vi.fn().mockResolvedValue(undefined),
  biometricPreloadPriority: {
    requestForeground: vi.fn(),
    canContinueBackground: vi.fn(() => true),
  },
}));

vi.mock('../../lib/faceAi', () => faceAiMocks);
vi.mock('../../lib/biometricPreloadScheduler', () => schedulerMocks);

const mockHubs: Hub[] = [
  { id: 'hub-1', name: 'Ayala Hub', active: true, description: null, latitude: null, longitude: null, attendanceRadiusM: null, createdAt: '', updatedAt: '' },
];

const mockZones: Zone[] = [
  { id: 'zone-1', name: 'Zone 1 - Ayala', hubId: 'hub-1', active: true, color: '#ff6600' } as unknown as Zone,
];

describe('UserForm 2-step stepper workflow', () => {
  let container: HTMLDivElement;
  let root: Root;
  const noop = () => undefined;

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

  const fillRequiredCreateFields = () => {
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
    setInput('name@gmail.com', 'ayala.hr@gmail.com');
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
  };

  it('blocks advancing from Step 1 to Step 2 in create mode when required fields are missing', () => {
    act(() => {
      root.render(
        <UserForm
          defaultRole="hr"
          zones={mockZones}
          hubs={mockHubs}
          onClose={noop}
        />,
      );
    });

    expect(container.querySelector('nav[aria-label="User setup steps"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="module-permissions-live-preview"]')).toBeNull();
    expect(container.querySelector('#personal')).not.toBeNull();

    const nextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Next: Module Access'),
    )!;
    act(() => {
      nextBtn.click();
    });

    expect(container.querySelector('[data-testid="module-permissions-live-preview"]')).toBeNull();
    expect(container.textContent).toContain('Please fix');
  });

  it('advances to Step 2 with live preview after valid Step 1 input and keeps Back + Create User controls', () => {
    act(() => {
      root.render(
        <UserForm
          defaultRole="hr"
          zones={mockZones}
          hubs={mockHubs}
          onClose={noop}
        />,
      );
    });

    fillRequiredCreateFields();

    const nextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Next: Module Access'),
    )!;
    act(() => {
      nextBtn.click();
    });

    expect(container.querySelector('#personal')).toBeNull();
    expect(container.querySelector('[data-testid="module-permissions-live-preview"]')).not.toBeNull();
    expect(container.querySelector('.dashboard-page [class*="max-w-"]')).toBeNull();

    const buttonsText = Array.from(container.querySelectorAll('button')).map((b) => b.textContent?.trim() ?? '');
    expect(buttonsText.some((t) => t === 'Back')).toBe(true);
    expect(buttonsText.some((t) => t.includes('Create User'))).toBe(true);
  });

  it('allows direct Step 2 tab jump when editing an existing non-Main-Admin staff account', () => {
    const existingStaff: AppUser = {
      id: 'staff-hr-1',
      name: 'Maria Clara',
      email: 'maria.hr@gmail.com',
      avatar: '',
      role: 'hr',
      zoneId: null,
      hubId: null,
      hubAccessScope: 'global',
      authorizedHubIds: [],
      allowedModules: ['dashboard', 'attendance', 'leave_absence'],
      isMainAdmin: false,
      status: 'active',
      employmentStatus: 'active',
      lastLogin: 0,
    };

    act(() => {
      root.render(
        <UserForm
          user={existingStaff}
          zones={mockZones}
          hubs={mockHubs}
          onClose={noop}
        />,
      );
    });

    const step2Tab = Array.from(container.querySelectorAll('nav[aria-label="User setup steps"] button')).find((b) =>
      b.textContent?.includes('Module Access & Live Preview'),
    ) as HTMLButtonElement;
    expect(step2Tab).toBeDefined();

    act(() => {
      step2Tab.click();
    });

    expect(container.querySelector('#personal')).toBeNull();
    expect(container.querySelector('[data-testid="module-permissions-live-preview"]')).not.toBeNull();
  });

  it('does not render the stepper for rider creation', () => {
    act(() => {
      root.render(
        <UserForm
          defaultRole="rider"
          zones={mockZones}
          hubs={mockHubs}
          onClose={noop}
        />,
      );
    });

    expect(container.querySelector('nav[aria-label="User setup steps"]')).toBeNull();
    expect(container.querySelector('[data-testid="module-permissions-live-preview"]')).toBeNull();
  });
});
