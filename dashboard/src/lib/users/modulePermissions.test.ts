import { describe, expect, it } from 'vitest';
import { ADMIN_ITEMS, HR_ITEMS, PAYROLL_ITEMS } from '../../components/common/sidebar/sidebarNavigation';
import {
  ALWAYS_ALLOWED_PAGES,
  applyModulePreset,
  filterSidebarItemsByModules,
  getAssignableCategoriesForRole,
  getDefaultModulesForRole,
  isPageAllowed,
  normalizeAllowedModulesForSave,
  resolveEffectiveAllowedModules,
  resolveSafePage,
} from './modulePermissions';

describe('modulePermissions', () => {
  it('Main Admin always retains full access regardless of explicit allowedModules subset', () => {
    const effective = resolveEffectiveAllowedModules({
      role: 'admin',
      isMainAdmin: true,
      allowedModules: ['monitoring'],
    });

    for (const key of getDefaultModulesForRole('admin')) {
      expect(effective.has(key)).toBe(true);
    }
    for (const alwaysKey of ALWAYS_ALLOWED_PAGES) {
      expect(effective.has(alwaysKey)).toBe(true);
    }
  });

  it('treats NULL allowedModules as full role defaults and explicit array as strict allowlist', () => {
    const defaultHr = resolveEffectiveAllowedModules({
      role: 'hr',
      isMainAdmin: false,
      allowedModules: null,
    });
    expect(defaultHr.has('attendance')).toBe(true);
    expect(defaultHr.has('payroll')).toBe(true);
    expect(defaultHr.has('geofence')).toBe(false);

    const restrictedHr = resolveEffectiveAllowedModules({
      role: 'hr',
      isMainAdmin: false,
      allowedModules: ['attendance', 'leave_absence', 'geofence'],
    });
    expect(restrictedHr.has('attendance')).toBe(true);
    expect(restrictedHr.has('leave_absence')).toBe(true);
    expect(restrictedHr.has('geofence')).toBe(false);
    expect(restrictedHr.has('payroll')).toBe(false);
    expect(restrictedHr.has('settings')).toBe(true);
    expect(restrictedHr.has('notifications')).toBe(true);
  });

  it('resolves safe landing pages when direct URL or dashboard is disallowed', () => {
    expect(
      resolveSafePage({
        role: 'admin',
        requestedPage: 'payroll-history',
        allowedModules: ['monitoring', 'payroll_history'],
      }),
    ).toBe('payroll_history');

    expect(
      resolveSafePage({
        role: 'admin',
        requestedPage: 'hubs',
        allowedModules: ['dashboard', 'monitoring'],
      }),
    ).toBe('dashboard');

    expect(
      resolveSafePage({
        role: 'admin',
        requestedPage: 'dashboard',
        allowedModules: ['attendance', 'daily_parcels'],
      }),
    ).toBe('attendance');

    expect(
      isPageAllowed({
        role: 'payroll',
        page: 'users',
        allowedModules: null,
      }),
    ).toBe(false);
  });

  it('filters sidebar links and prunes empty section headers', () => {
    const hrPayrollOnly = resolveEffectiveAllowedModules({
      role: 'admin',
      allowedModules: ['payroll', 'payroll_adjustments', 'payroll_history'],
    });

    const filtered = filterSidebarItemsByModules(ADMIN_ITEMS, hrPayrollOnly);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].type).toBe('section');
    if (filtered[0].type === 'section') {
      expect(filtered[0].title).toBe('Payroll & Approvals');
      expect(filtered[0].items.map((item) => item.key)).toEqual([
        'payroll',
        'payroll_adjustments',
        'payroll_history',
      ]);
    }

    const fullPayroll = resolveEffectiveAllowedModules({ role: 'payroll', allowedModules: null });
    expect(filterSidebarItemsByModules(PAYROLL_ITEMS, fullPayroll)).toHaveLength(PAYROLL_ITEMS.length);
    const fullHr = resolveEffectiveAllowedModules({ role: 'hr', allowedModules: null });
    expect(filterSidebarItemsByModules(HR_ITEMS, fullHr)).toHaveLength(HR_ITEMS.length);
  });

  it('clamps presets to role ceiling and normalizes full-role selections to null on save', () => {
    const hrHubOps = applyModulePreset('hr', 'hub_operations');
    expect(hrHubOps).not.toContain('geofence');
    expect(hrHubOps).not.toContain('hubs');
    expect(hrHubOps).toContain('monitoring');

    const payrollSubset = applyModulePreset('payroll', 'hr_and_payroll');
    expect(payrollSubset).toContain('computation');
    expect(payrollSubset).not.toContain('users');

    const adminFull = getDefaultModulesForRole('admin');
    expect(normalizeAllowedModulesForSave('admin', adminFull)).toBeNull();
    expect(normalizeAllowedModulesForSave('admin', ['payroll', 'monitoring', 'monitoring'])).toEqual([
      'monitoring',
      'payroll',
    ]);

    const payrollCategories = getAssignableCategoriesForRole('payroll');
    expect(payrollCategories.some((c) => c.id === 'fleet')).toBe(false);
  });
});
