import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  getSidebarNavigation,
  ROLE_LABEL,
  type PageKey,
  type SidebarRole,
} from '../common/sidebar/sidebarNavigation';
import {
  MODULE_PRESETS,
  applyModulePreset,
  filterSidebarItemsByModules,
  getAssignableCategoriesForRole,
  getDefaultModulesForRole,
  resolveEffectiveAllowedModules,
  resolveSafePage,
  type ModulePresetId,
} from '../../lib/users/modulePermissions';

interface UserModulePermissionsSectionProps {
  role: SidebarRole;
  selectedModules: PageKey[];
  onChange: (nextModules: PageKey[]) => void;
  userName: string;
  hubAccessScope: 'global' | 'assigned';
  hubNames: string[];
  isTargetMainAdmin?: boolean;
  disabled?: boolean;
  error?: string;
  stepperMode?: boolean;
}

const MODULE_TITLE_LOOKUP: Partial<Record<PageKey, string>> = {
  dashboard: 'Dashboard',
  monitoring: 'Live Monitoring',
  geofence: 'Geofence & Zones',
  hubs: 'Hub Management',
  attendance: 'Attendance Logs',
  users: 'User & Staff Directory',
  rider_assignments: 'Rider Assignments',
  rider_scheduling: 'Rider Scheduling',
  leave_absence: 'Leave & Absence',
  attendance_policy: 'Attendance Policy',
  fms_import: 'Parcel Data Import',
  daily_parcels: 'Daily Parcel Entry',
  parcel_history: 'Parcel History',
  parcel_rates: 'Parcel Rate Settings',
  payroll: 'Payroll Approvals',
  computation: 'Salary Computation',
  payroll_adjustments: 'Payroll Adjustments',
  payroll_history: 'Payroll History',
  reports: 'Workforce Analytics / Reports',
  reviews: 'Review Moderation',
  audit_logs: 'System Audit Logs',
  notifications: 'Notification Center',
  settings: 'Account Settings',
};

export function UserModulePermissionsSection({
  role,
  selectedModules,
  onChange,
  userName,
  hubAccessScope,
  hubNames,
  isTargetMainAdmin = false,
  disabled = false,
  error,
  stepperMode = false,
}: UserModulePermissionsSectionProps) {
  const categories = useMemo(() => getAssignableCategoriesForRole(role), [role]);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  useEffect(() => {
    setActiveCategory('all');
  }, [role]);
  const visibleCategories = useMemo(
    () => (activeCategory === 'all' ? categories : categories.filter((c) => c.id === activeCategory)),
    [categories, activeCategory],
  );
  const roleDefaults = useMemo(() => getDefaultModulesForRole(role), [role]);
  const selectedSet = useMemo(() => new Set<PageKey>(selectedModules), [selectedModules]);

  const effectiveAllowed = useMemo(
    () =>
      resolveEffectiveAllowedModules({
        role,
        isMainAdmin: isTargetMainAdmin,
        allowedModules: isTargetMainAdmin ? null : selectedModules,
      }),
    [role, isTargetMainAdmin, selectedModules],
  );

  const { items: rawSidebarItems, accents } = useMemo(() => getSidebarNavigation(role), [role]);
  const previewSidebarItems = useMemo(
    () => filterSidebarItemsByModules(rawSidebarItems, effectiveAllowed),
    [rawSidebarItems, effectiveAllowed],
  );

  const landingPage = useMemo(
    () =>
      resolveSafePage({
        role,
        requestedPage: 'dashboard',
        isMainAdmin: isTargetMainAdmin,
        allowedModules: isTargetMainAdmin ? null : selectedModules,
      }),
    [role, isTargetMainAdmin, selectedModules],
  );

  const enabledRoleModules = useMemo(
    () => roleDefaults.filter((key) => effectiveAllowed.has(key)),
    [roleDefaults, effectiveAllowed],
  );
  const disabledRoleModules = useMemo(
    () => roleDefaults.filter((key) => !effectiveAllowed.has(key)),
    [roleDefaults, effectiveAllowed],
  );

  const hubLabel =
    hubAccessScope === 'global'
      ? 'All Hubs'
      : hubNames.length > 0
        ? hubNames.join(', ')
        : 'Assigned hubs (none selected)';

  const toggleModule = (key: PageKey) => {
    if (disabled || isTargetMainAdmin) return;
    if (selectedSet.has(key)) {
      onChange(selectedModules.filter((item) => item !== key));
    } else {
      onChange([...selectedModules, key]);
    }
  };

  const setCategoryModules = (keys: PageKey[], enable: boolean) => {
    if (disabled || isTargetMainAdmin) return;
    const keySet = new Set(keys);
    if (enable) {
      const merged = new Set<PageKey>([...selectedModules, ...keys]);
      onChange(Array.from(merged));
    } else {
      onChange(selectedModules.filter((item) => !keySet.has(item)));
    }
  };

  const handlePreset = (presetId: ModulePresetId) => {
    if (disabled || isTargetMainAdmin) return;
    onChange(applyModulePreset(role, presetId));
  };

  return (
    <section
      id="staff-module-permissions"
      className={`bg-white rounded-xl border border-border shadow-sm ${
        stepperMode
          ? 'p-4 md:p-5 flex flex-col gap-3.5 xl:h-[calc(100dvh-188px)] xl:min-h-[540px]'
          : 'p-5 md:p-6 space-y-5'
      }`}
      aria-label="Module Access and Live UI Preview"
    >
      {/* Header */}
      <div className={`flex flex-col gap-3 border-b border-border sm:flex-row sm:items-center sm:justify-between ${stepperMode ? 'pb-3 shrink-0' : 'pb-4'}`}>
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-sm font-bold text-accent-foreground uppercase tracking-wider">
              Module Access &amp; Live UI Preview
            </h2>
          </div>
          <p className="text-xs text-muted-foreground">
            Control which modules this {ROLE_LABEL[role]} account can access. Unselected modules are hidden from the UI and enforced on the backend.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 tabular-nums">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {enabledRoleModules.length} enabled
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-panel-bg px-2.5 py-1 text-xs font-semibold text-muted-foreground tabular-nums">
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            {disabledRoleModules.length} disabled
          </span>
        </div>
      </div>

      {isTargetMainAdmin && (
        <div
          className="flex items-start gap-3 rounded-xl border border-primary/25 bg-accent/50 p-4 text-xs"
          role="status"
        >
          <Lock className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              Main Admin always retains full access to all system modules.
            </p>
            <p className="text-muted-foreground">
              Per-user module restrictions cannot be applied to a Main Admin account.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className={stepperMode ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 xl:flex-1 xl:min-h-0 items-stretch' : 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'}>
        {/* LEFT: Categorized Module Switches */}
        <div className={stepperMode ? 'xl:col-span-7 flex flex-col min-h-0 gap-3 min-w-0' : 'xl:col-span-7 space-y-4 min-w-0'}>
          {!isTargetMainAdmin && (
            <div className={`rounded-xl border border-border bg-panel-bg/60 p-3 space-y-2 ${stepperMode ? 'shrink-0' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Quick Access Presets
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Personal Settings &amp; Notifications always stay available.
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {MODULE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handlePreset(preset.id)}
                    title={preset.description}
                    className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-accent/40 disabled:opacity-50 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {categories.length > 1 && (
            <div
              className={`flex flex-wrap items-center gap-1.5 ${stepperMode ? 'shrink-0' : ''}`}
              role="group"
              aria-label="Filter modules by category"
            >
              <button
                type="button"
                onClick={() => setActiveCategory('all')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  activeCategory === 'all'
                    ? 'border-primary/40 bg-accent text-accent-foreground'
                    : 'border-border bg-white text-muted-foreground hover:text-foreground'
                }`}
              >
                All ({enabledRoleModules.length}/{roleDefaults.length})
              </button>
              {categories.map((category) => {
                const keys = category.modules.map((m) => m.key);
                const enabledCount = keys.filter((k) => effectiveAllowed.has(k)).length;
                const active = activeCategory === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setActiveCategory(category.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                      active
                        ? 'border-primary/40 bg-accent text-accent-foreground'
                        : 'border-border bg-white text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {category.title} ({enabledCount}/{keys.length})
                  </button>
                );
              })}
            </div>
          )}

          <div className={stepperMode ? 'flex-1 overflow-y-auto pr-1 space-y-2.5 min-h-0' : 'space-y-3'}>
            {visibleCategories.map((category) => {
              const categoryKeys = category.modules.map((m) => m.key);
              const enabledInCategory = categoryKeys.filter((k) => effectiveAllowed.has(k)).length;
              const allInCategoryEnabled = enabledInCategory === categoryKeys.length;

              return (
                <div
                  key={category.id}
                  className="rounded-xl border border-border bg-white overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-panel-bg/60 px-4 py-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-bold text-foreground">
                        {category.title}
                      </span>
                      <span className="rounded-full border border-border bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground tabular-nums">
                        {enabledInCategory}/{categoryKeys.length}
                      </span>
                    </div>

                    {!isTargetMainAdmin && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => setCategoryModules(categoryKeys, !allInCategoryEnabled)}
                        className="text-[11px] font-semibold text-primary hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {allInCategoryEnabled ? 'Disable group' : 'Enable all'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3">
                    {category.modules.map((mod) => {
                      const checked = effectiveAllowed.has(mod.key);
                      const isLocked = disabled || isTargetMainAdmin;
                      return (
                        <button
                          key={mod.key}
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          aria-label={`${mod.label} module access`}
                          disabled={isLocked}
                          onClick={() => toggleModule(mod.key)}
                          className={`text-left rounded-lg border p-3 transition flex items-start justify-between gap-3 ${
                            checked
                              ? 'border-primary/40 bg-accent/35 shadow-2xs'
                              : 'border-border bg-panel-bg/40 opacity-80 hover:opacity-100'
                          } ${isLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-foreground">
                                {mod.label}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                                  checked
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-white text-muted-foreground border border-border'
                                }`}
                              >
                                {checked ? 'Enabled' : 'Disabled'}
                              </span>
                            </div>
                            <p className="text-[11px] leading-snug text-muted-foreground">
                              {mod.description}
                            </p>
                          </div>

                          <span
                            aria-hidden="true"
                            className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                              checked ? 'bg-primary justify-end' : 'bg-border justify-start'
                            }`}
                          >
                            <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Live UI Preview */}
        <div
          data-testid="module-permissions-live-preview"
          className={`xl:col-span-5 rounded-xl border border-border bg-panel-bg overflow-hidden shadow-sm min-w-0 ${
            stepperMode ? 'flex flex-col min-h-0' : 'xl:sticky xl:top-36'
          }`}
        >
          <div className={`flex items-center justify-between gap-2 border-b border-border bg-white px-4 py-3 ${stepperMode ? 'shrink-0' : ''}`}>
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                Live UI Preview
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live sync
            </span>
          </div>

          <div className={stepperMode ? 'flex-1 overflow-y-auto p-3.5 space-y-3 min-h-0' : 'p-3.5 space-y-3'}>
            {/* Simulated Application Frame */}
            <div className="rounded-xl border border-border bg-panel-bg overflow-hidden shadow-xs">
              {/* Simulated Topbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-white px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-foreground truncate">
                    {userName.trim() || 'New User'}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${accents.badgeBg} ${accents.badgeBorder} ${accents.text}`}
                  >
                    {isTargetMainAdmin ? 'Main Admin' : ROLE_LABEL[role]}
                  </span>
                </div>
                <span className="rounded border border-border bg-panel-bg px-2 py-0.5 text-[10px] font-medium text-muted-foreground truncate">
                  {hubLabel}
                </span>
              </div>

              {/* Simulated Sidebar + Workspace */}
              <div className="grid grid-cols-1 sm:grid-cols-12 min-h-[290px]">
                {/* Simulated Sidebar */}
                <aside
                  aria-label="Preview sidebar navigation"
                  className="sm:col-span-5 border-b sm:border-b-0 sm:border-r border-border bg-white p-2.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="px-1.5 pb-1.5 border-b border-border/70 flex items-center justify-between">
                      <span className="text-[10px] font-bold tracking-tight text-foreground">
                        MKBRiderTrack
                      </span>
                      <span className="text-[9px] font-mono text-muted-foreground">
                        NAV
                      </span>
                    </div>

                    {previewSidebarItems.length === 0 ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[10px] font-medium text-amber-800">
                        No operational modules enabled.
                      </div>
                    ) : (
                      <nav className="space-y-1.5">
                        {previewSidebarItems.map((item) => {
                          if (item.type === 'link') {
                            const Icon = item.icon;
                            const isLanding = item.key === landingPage;
                            return (
                              <div
                                key={item.key}
                                className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium ${
                                  isLanding
                                    ? `${accents.activeBg} ${accents.text} font-semibold`
                                    : 'text-foreground'
                                }`}
                              >
                                <Icon className={`h-3 w-3 shrink-0 ${isLanding ? accents.iconActive : 'text-muted-foreground'}`} />
                                <span className="truncate">{item.label}</span>
                              </div>
                            );
                          }

                          return (
                            <div key={item.title} className="space-y-0.5 pt-1">
                              <div className="px-1.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground truncate">
                                {item.title}
                              </div>
                              {item.items.map((child) => {
                                const ChildIcon = child.icon;
                                const isLanding = child.key === landingPage;
                                return (
                                  <div
                                    key={child.key}
                                    className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium ${
                                      isLanding
                                        ? `${accents.activeBg} ${accents.text} font-semibold`
                                        : 'text-foreground'
                                    }`}
                                  >
                                    <ChildIcon className={`h-3 w-3 shrink-0 ${isLanding ? accents.iconActive : 'text-muted-foreground'}`} />
                                    <span className="truncate">{child.label}</span>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                      </nav>
                    )}
                  </div>

                  {/* Always-on personal pages */}
                  <div className="border-t border-border/70 pt-2 space-y-1">
                    <div className="px-1.5 text-[9px] font-mono uppercase tracking-wider text-muted-foreground">
                      Always Available
                    </div>
                    <div className="flex items-center gap-1.5 px-2 py-0.5 text-[10px] text-muted-foreground">
                      <Bell className="h-3 w-3 shrink-0" />
                      <span>Notification Center</span>
                    </div>
                    <div className="flex items-center gap-1.5 px-2 py-0.5 text-[10px] text-muted-foreground">
                      <SettingsIcon className="h-3 w-3 shrink-0" />
                      <span>Settings</span>
                    </div>
                  </div>
                </aside>

                {/* Simulated Dashboard View */}
                <div
                  aria-label="Preview dashboard workspace"
                  className="sm:col-span-7 p-3 space-y-2.5 bg-panel-bg"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground">
                        Initial Landing View
                      </p>
                      <p className="text-xs font-bold text-foreground truncate">
                        {MODULE_TITLE_LOOKUP[landingPage] ?? landingPage}
                      </p>
                    </div>
                    <span className="rounded border border-border bg-white px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground shrink-0">
                      {enabledRoleModules.length} active
                    </span>
                  </div>

                  {enabledRoleModules.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-red-300 bg-red-50/70 p-3 text-[11px] text-red-700">
                      Select at least 1 module so this user has an operational workspace.
                    </div>
                  ) : effectiveAllowed.has('dashboard') ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="rounded-lg border border-border bg-white p-2">
                          <div className="text-[9px] font-semibold uppercase text-muted-foreground">
                            Scope
                          </div>
                          <div className="text-[11px] font-bold text-foreground truncate">
                            {hubAccessScope === 'global' ? 'Global' : `${hubNames.length || 0} Hub`}
                          </div>
                        </div>
                        <div className="rounded-lg border border-border bg-white p-2">
                          <div className="text-[9px] font-semibold uppercase text-muted-foreground">
                            Modules
                          </div>
                          <div className="text-[11px] font-bold text-primary tabular-nums">
                            {enabledRoleModules.length} / {roleDefaults.length}
                          </div>
                        </div>
                      </div>

                      {effectiveAllowed.has('monitoring') && (
                        <div className="rounded-lg border border-border bg-white p-2 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold text-foreground">
                            Live Rider Map Widget
                          </span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
                            Visible
                          </span>
                        </div>
                      )}

                      {effectiveAllowed.has('attendance') && (
                        <div className="rounded-lg border border-border bg-white p-2 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold text-foreground">
                            Attendance Logs Widget
                          </span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
                            Visible
                          </span>
                        </div>
                      )}

                      {(effectiveAllowed.has('payroll') || effectiveAllowed.has('computation') || effectiveAllowed.has('payroll_adjustments')) && (
                        <div className="rounded-lg border border-border bg-white p-2 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold text-foreground">
                            Payroll Summary Access
                          </span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
                            Visible
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-border bg-white p-3 space-y-1.5">
                      <span className="inline-block rounded bg-accent px-1.5 py-0.5 text-[9px] font-bold uppercase text-accent-foreground">
                        Dashboard Hidden
                      </span>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Sign-in redirects straight to <strong className="text-foreground">{MODULE_TITLE_LOOKUP[landingPage] ?? landingPage}</strong>.
                      </p>
                    </div>
                  )}

                  {/* Hidden modules clear indicator */}
                  {disabledRoleModules.length > 0 && (
                    <div className="rounded-lg border border-border bg-white p-2.5 space-y-1.5">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                        Hidden from User ({disabledRoleModules.length})
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {disabledRoleModules.slice(0, 8).map((key) => (
                          <span
                            key={key}
                            className="rounded border border-border bg-panel-bg px-1.5 py-0.5 text-[9px] text-muted-foreground line-through"
                          >
                            {MODULE_TITLE_LOOKUP[key] ?? key}
                          </span>
                        ))}
                        {disabledRoleModules.length > 8 && (
                          <span className="px-1 py-0.5 text-[9px] font-mono text-muted-foreground">
                            +{disabledRoleModules.length - 8} more
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
