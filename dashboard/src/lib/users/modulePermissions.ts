import type { PageKey, SidebarItem, SidebarRole } from '../../components/common/sidebar/sidebarNavigation';

export const ALWAYS_ALLOWED_PAGES: readonly PageKey[] = ['settings', 'notifications'];

export interface ModuleDefinition {
  key: PageKey;
  label: string;
  description: string;
  roles: readonly SidebarRole[];
}

export interface ModuleCategory {
  id: string;
  title: string;
  modules: readonly ModuleDefinition[];
}

export const MODULE_CATEGORIES: readonly ModuleCategory[] = [
  {
    id: 'overview',
    title: 'Overview',
    modules: [
      {
        key: 'dashboard',
        label: 'Dashboard',
        description: 'Role home summary cards, fleet KPIs, and quick actions.',
        roles: ['admin', 'hr', 'payroll'],
      },
    ],
  },
  {
    id: 'fleet',
    title: 'Fleet & Operations',
    modules: [
      {
        key: 'monitoring',
        label: 'Live Monitoring',
        description: 'Real-time rider GPS map, status rail, and violation ticker.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'geofence',
        label: 'Geofence & Zones',
        description: 'Create and edit hub delivery geofence circles and polygons.',
        roles: ['admin'],
      },
      {
        key: 'hubs',
        label: 'Hub Management',
        description: 'Manage operational warehouse hubs and attendance coordinates.',
        roles: ['admin'],
      },
    ],
  },
  {
    id: 'workforce',
    title: 'Workforce & Users',
    modules: [
      {
        key: 'attendance',
        label: 'Attendance Logs',
        description: 'Daily shift attendance logs, clock verification, and corrections.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'users',
        label: 'User & Staff Directory',
        description: 'Manage staff accounts, riders, credentials, and biometrics.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'rider_assignments',
        label: 'Rider Assignments',
        description: 'Permanent hub transfers and temporary rider deployments.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'rider_scheduling',
        label: 'Rider Scheduling',
        description: 'Plan dated rider work schedules and day-off entries.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'leave_absence',
        label: 'Leave & Absence',
        description: 'Review rider leave requests, absence notices, and consequences.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'attendance_policy',
        label: 'Attendance Policy',
        description: 'Configure shift cutoffs, late thresholds, and policy rules.',
        roles: ['admin', 'hr', 'payroll'],
      },
    ],
  },
  {
    id: 'parcels',
    title: 'Parcel Operations',
    modules: [
      {
        key: 'fms_import',
        label: 'Parcel Data Import',
        description: 'Import daily FMS spreadsheets and map external rider IDs.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'daily_parcels',
        label: 'Daily Parcel Entry',
        description: 'Record and correct daily rider parcel delivery counts.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'parcel_history',
        label: 'Parcel History',
        description: 'Search historical parcel delivery manifests and audit trails.',
        roles: ['admin', 'hr', 'payroll'],
      },
      {
        key: 'parcel_rates',
        label: 'Parcel Rate Settings',
        description: 'View or configure standard and bulky parcel payout rates.',
        roles: ['admin', 'hr', 'payroll'],
      },
    ],
  },
  {
    id: 'payroll',
    title: 'Payroll & Approvals',
    modules: [
      {
        key: 'payroll',
        label: 'Payroll Approvals',
        description: 'Inspect, verify, approve, and mark submitted payroll batches paid.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'computation',
        label: 'Salary Computation',
        description: 'Compute draft rider payroll cutoffs and itemized adjustments.',
        roles: ['payroll'],
      },
      {
        key: 'payroll_adjustments',
        label: 'Payroll Adjustments',
        description: 'Manage rider earnings, deduction obligations, and absence links.',
        roles: ['admin', 'hr', 'payroll'],
      },
      {
        key: 'payroll_history',
        label: 'Payroll History',
        description: 'Read-only archive of finalized payroll cutoffs and payslips.',
        roles: ['admin', 'hr', 'payroll'],
      },
    ],
  },
  {
    id: 'governance',
    title: 'Analytics & Governance',
    modules: [
      {
        key: 'reports',
        label: 'Workforce Analytics / Reports',
        description: 'Operational insights, payroll reports, and data exports.',
        roles: ['admin', 'hr', 'payroll'],
      },
      {
        key: 'reviews',
        label: 'Review Moderation',
        description: 'Approve or remove public customer feedback submissions.',
        roles: ['admin', 'hr'],
      },
      {
        key: 'audit_logs',
        label: 'System Audit Logs',
        description: 'Security trail, unauthorized attempts, and operational logs.',
        roles: ['admin', 'hr'],
      },
    ],
  },
];

export const ASSIGNABLE_MODULE_KEYS: readonly PageKey[] = MODULE_CATEGORIES.flatMap(
  (category) => category.modules.map((mod) => mod.key),
);

const MODULE_ORDER_INDEX = new Map<PageKey, number>(
  ASSIGNABLE_MODULE_KEYS.map((key, index) => [key, index]),
);

export type ModulePresetId = 'full_role' | 'hub_operations' | 'hr_and_payroll' | 'clear';

export interface ModulePreset {
  id: ModulePresetId;
  label: string;
  description: string;
}

export const MODULE_PRESETS: readonly ModulePreset[] = [
  {
    id: 'full_role',
    label: 'Full Role',
    description: 'All modules available for this role',
  },
  {
    id: 'hub_operations',
    label: 'Hub Operations',
    description: 'Fleet, attendance, riders, and daily parcels',
  },
  {
    id: 'hr_and_payroll',
    label: 'HR & Payroll',
    description: 'Attendance, workforce, payroll approvals, and reports',
  },
  {
    id: 'clear',
    label: 'Clear',
    description: 'Uncheck all modules to select manually',
  },
];

const PRESET_MODULE_KEYS: Record<Exclude<ModulePresetId, 'full_role' | 'clear'>, readonly PageKey[]> = {
  hub_operations: [
    'dashboard',
    'monitoring',
    'geofence',
    'hubs',
    'attendance',
    'users',
    'rider_assignments',
    'rider_scheduling',
    'leave_absence',
    'fms_import',
    'daily_parcels',
    'parcel_history',
  ],
  hr_and_payroll: [
    'dashboard',
    'attendance',
    'users',
    'rider_assignments',
    'rider_scheduling',
    'leave_absence',
    'attendance_policy',
    'payroll',
    'computation',
    'payroll_adjustments',
    'payroll_history',
    'parcel_rates',
    'reports',
  ],
};

export function getDefaultModulesForRole(role: SidebarRole): PageKey[] {
  return MODULE_CATEGORIES.flatMap((category) =>
    category.modules
      .filter((mod) => mod.roles.includes(role))
      .map((mod) => mod.key),
  );
}

export function getAssignableCategoriesForRole(role: SidebarRole): Array<{
  id: string;
  title: string;
  modules: ModuleDefinition[];
}> {
  return MODULE_CATEGORIES.map((category) => ({
    id: category.id,
    title: category.title,
    modules: category.modules.filter((mod) => mod.roles.includes(role)),
  })).filter((category) => category.modules.length > 0);
}

export function applyModulePreset(role: SidebarRole, presetId: ModulePresetId): PageKey[] {
  if (presetId === 'clear') return [];
  const roleDefaults = getDefaultModulesForRole(role);
  if (presetId === 'full_role') return roleDefaults;

  const allowedSet = new Set(roleDefaults);
  return PRESET_MODULE_KEYS[presetId].filter((key) => allowedSet.has(key));
}

export function resolveEffectiveAllowedModules(input: {
  role: SidebarRole;
  isMainAdmin?: boolean;
  allowedModules?: readonly string[] | null;
}): Set<PageKey> {
  const roleDefaults = getDefaultModulesForRole(input.role);
  const roleCeiling = new Set<PageKey>(roleDefaults);
  const effective = new Set<PageKey>(ALWAYS_ALLOWED_PAGES);

  if (input.isMainAdmin || input.allowedModules == null) {
    for (const key of roleDefaults) {
      effective.add(key);
    }
    return effective;
  }

  for (const rawKey of input.allowedModules) {
    const key = rawKey as PageKey;
    if (roleCeiling.has(key)) {
      effective.add(key);
    }
  }
  return effective;
}

export function normalizePageKey(page: PageKey | string): PageKey {
  return String(page).replace(/-/g, '_') as PageKey;
}

export function isPageAllowed(input: {
  role: SidebarRole;
  page: PageKey | string;
  isMainAdmin?: boolean;
  allowedModules?: readonly string[] | null;
}): boolean {
  const normalized = normalizePageKey(input.page);
  const allowed = resolveEffectiveAllowedModules(input);
  return allowed.has(normalized);
}

export function resolveSafePage(input: {
  role: SidebarRole;
  requestedPage: PageKey | string;
  isMainAdmin?: boolean;
  allowedModules?: readonly string[] | null;
}): PageKey {
  const normalized = normalizePageKey(input.requestedPage);
  const allowed = resolveEffectiveAllowedModules(input);
  if (allowed.has(normalized)) return normalized;
  if (allowed.has('dashboard')) return 'dashboard';

  const firstModule = ASSIGNABLE_MODULE_KEYS.find((key) => allowed.has(key));
  return firstModule ?? 'settings';
}

export function filterSidebarItemsByModules(
  items: SidebarItem[],
  allowed: Set<PageKey>,
): SidebarItem[] {
  const filtered: SidebarItem[] = [];

  for (const item of items) {
    if (item.type === 'link') {
      if (allowed.has(item.key)) filtered.push(item);
      continue;
    }

    const visibleChildren = item.items.filter((child) => allowed.has(child.key));
    if (visibleChildren.length > 0) {
      filtered.push({
        ...item,
        items: visibleChildren,
      });
    }
  }

  return filtered;
}

export function normalizeAllowedModulesForSave(
  role: SidebarRole,
  selected: readonly PageKey[],
): PageKey[] | null {
  const roleDefaults = getDefaultModulesForRole(role);
  const roleCeiling = new Set<PageKey>(roleDefaults);
  const unique = Array.from(
    new Set(selected.filter((key) => roleCeiling.has(key))),
  ).sort((a, b) => (MODULE_ORDER_INDEX.get(a) ?? 999) - (MODULE_ORDER_INDEX.get(b) ?? 999));

  if (unique.length === roleDefaults.length) {
    return null;
  }
  return unique;
}
