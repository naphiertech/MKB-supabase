import { supabase } from '../../lib/supabaseClient';

export interface AttendancePolicyConfiguration {
  id: string;
  late_threshold: string; // "08:15:00"
  time_in_open?: string | null;
  time_in_close?: string | null;
  time_out_open?: string | null;
  time_out_close?: string | null;
  effective_from: string; // "YYYY-MM-DD"
  effective_until: string | null; // "YYYY-MM-DD" or null
  active: boolean;
  change_reason: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendancePolicyAudit {
  id: string;
  policy_configuration_id: string;
  action: 'INSERT' | 'UPDATE' | 'DEACTIVATE';
  changed_by: string | null;
  changed_at: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  change_reason: string;
}

export interface AttendancePolicyAuditWithPerson extends AttendancePolicyAudit {
  changedByName: string;
}

export interface AttendanceClockWindowsInput {
  timeInOpen?: string | null;
  timeInClose?: string | null;
  timeOutOpen?: string | null;
  timeOutClose?: string | null;
}

export interface AttendanceClockWindows {
  timeInOpen: string | null;
  timeInClose: string;
  timeOutOpen: string | null;
  timeOutClose: string | null;
}

export interface ClockWindowEvaluation {
  allowed: boolean;
  status: 'open' | 'before_open' | 'after_close';
  openTime: string | null;
  closeTime: string | null;
  message: string | null;
}

export interface UpdateCurrentClockWindowsInput extends AttendanceClockWindowsInput {
  reason: string;
}

export interface AttendancePolicyInput extends AttendanceClockWindowsInput {
  lateThreshold: string; // "08:15" or "08:15:00"
  effectiveFrom: string; // "YYYY-MM-DD"
  reason: string;
}

export const DEFAULT_LATE_THRESHOLD = '08:15:00';
export const DEFAULT_TIME_IN_CLOSE = '17:00:00';
export const ATTENDANCE_POLICY_TIME_ZONE = 'Asia/Manila';

export function manilaDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ATTENDANCE_POLICY_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export const localDateString = manilaDateString;

export function addDays(date: string, amount: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

/**
 * Standardizes a time string to "HH:mm:ss" format.
 * Accepts "08:15", "8:15", "08:15:00", or Date ISO strings.
 */
export function normalizeTimeString(timeStr: string): string {
  const clean = timeStr.trim();
  if (clean.includes('T')) {
    // Parse ISO timestamp at Manila timezone (+08:00)
    const d = new Date(clean);
    if (!isNaN(d.getTime())) {
      const phTime = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
      const h = String(phTime.getHours()).padStart(2, '0');
      const m = String(phTime.getMinutes()).padStart(2, '0');
      const s = String(phTime.getSeconds()).padStart(2, '0');
      return `${h}:${m}:${s}`;
    }
  }

  const parts = clean.split(':');
  if (parts.length >= 2) {
    const h = String(Number(parts[0])).padStart(2, '0');
    const m = String(Number(parts[1])).padStart(2, '0');
    const s = parts[2] ? String(Number(parts[2])).padStart(2, '0') : '00';
    return `${h}:${m}:${s}`;
  }
  return clean;
}

/**
 * Formats "08:15:00" or "08:15" to a human-readable 12-hour string (e.g. "8:15 AM").
 */
export function formatTime12Hour(timeStr: string): string {
  const norm = normalizeTimeString(timeStr);
  const [hStr, mStr] = norm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (isNaN(h) || isNaN(m)) return timeStr;

  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Pure comparison function: Checks if timeA is strictly after timeB.
 * Time strings should be in "HH:mm:ss" or "HH:mm" format.
 */
export function isTimePastThreshold(timeToCheck: string, threshold: string): boolean {
  const normTime = normalizeTimeString(timeToCheck);
  const normThreshold = normalizeTimeString(threshold);

  const [tH, tM, tS = 0] = normTime.split(':').map(Number);
  const [thH, thM, thS = 0] = normThreshold.split(':').map(Number);

  const timeSeconds = tH * 3600 + tM * 60 + tS;
  const thresholdSeconds = thH * 3600 + thM * 60 + thS;

  return timeSeconds > thresholdSeconds;
}

function isValidNormalizedTime(timeStr: string): boolean {
  if (!/^\d{2}:\d{2}:\d{2}$/.test(timeStr)) return false;
  const [h, m, s] = timeStr.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 && s >= 0 && s <= 59;
}

function timeToSeconds(timeStr: string): number {
  const [h, m, s = 0] = normalizeTimeString(timeStr).split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

export function normalizeOptionalTime(timeStr?: string | null): string | null {
  if (!timeStr || !timeStr.trim()) return null;
  return normalizeTimeString(timeStr);
}

export function manilaClockTimeString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ATTENDANCE_POLICY_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.hour}:${values.minute}:${values.second}`;
}

export function validateClockWindowsInput(windows: AttendanceClockWindowsInput): string | null {
  const inOpen = normalizeOptionalTime(windows.timeInOpen);
  if (inOpen && !isValidNormalizedTime(inOpen)) {
    return 'Please provide a valid Time In open time.';
  }

  const rawInClose = windows.timeInClose === undefined ? DEFAULT_TIME_IN_CLOSE : windows.timeInClose;
  const inClose = normalizeOptionalTime(rawInClose);
  if (!inClose || !isValidNormalizedTime(inClose)) {
    return 'Please provide a valid Time In cutoff time (e.g. 5:00 PM).';
  }

  const outOpen = normalizeOptionalTime(windows.timeOutOpen);
  if (outOpen && !isValidNormalizedTime(outOpen)) {
    return 'Please provide a valid Time Out open time.';
  }

  const outClose = normalizeOptionalTime(windows.timeOutClose);
  if (outClose && !isValidNormalizedTime(outClose)) {
    return 'Please provide a valid Time Out close time.';
  }

  if (inOpen && timeToSeconds(inOpen) >= timeToSeconds(inClose)) {
    return 'Time In open time must be earlier than Time In cutoff time.';
  }

  if (outOpen && outClose && timeToSeconds(outOpen) >= timeToSeconds(outClose)) {
    return 'Time Out open time must be earlier than Time Out close time.';
  }

  return null;
}

/**
 * Validates user input when creating/scheduling an attendance policy.
 */
export function validateAttendancePolicyInput(
  input: AttendancePolicyInput,
  today = localDateString()
): string | null {
  const normThreshold = normalizeTimeString(input.lateThreshold);
  if (!isValidNormalizedTime(normThreshold)) {
    return 'Please provide a valid late threshold time (e.g. 08:15 AM).';
  }

  const windowError = validateClockWindowsInput(input);
  if (windowError) return windowError;

  if (!input.effectiveFrom || input.effectiveFrom <= today) {
    return 'Effective date must be a future date.';
  }

  if (!input.reason || !input.reason.trim()) {
    return 'A reason is required for every policy change.';
  }

  return null;
}

/**
 * Resolves the effective policy configuration for a given attendance date.
 * If multiple policies match, it selects the active policy whose [effective_from, effective_until]
 * range encompasses targetDate.
 */
export function getEffectiveAttendancePolicy(
  configurations: AttendancePolicyConfiguration[],
  targetDate = localDateString()
): AttendancePolicyConfiguration | null {
  const activeConfigs = configurations.filter((c) => c.active);

  return (
    activeConfigs.find(
      (c) =>
        c.effective_from <= targetDate &&
        (!c.effective_until || c.effective_until >= targetDate)
    ) ?? null
  );
}

/**
 * Returns the effective late threshold string ("HH:mm:ss") for targetDate,
 * falling back to DEFAULT_LATE_THRESHOLD ("08:15:00") if unconfigured.
 */
export function resolveLateThreshold(
  configurations: AttendancePolicyConfiguration[],
  targetDate = localDateString()
): string {
  const policy = getEffectiveAttendancePolicy(configurations, targetDate);
  return policy?.late_threshold || DEFAULT_LATE_THRESHOLD;
}

export function resolveAttendanceClockWindows(
  configurations: AttendancePolicyConfiguration[],
  targetDate = localDateString()
): AttendanceClockWindows {
  const policy = getEffectiveAttendancePolicy(configurations, targetDate);
  return {
    timeInOpen: policy?.time_in_open ? normalizeTimeString(policy.time_in_open) : null,
    timeInClose: policy?.time_in_close ? normalizeTimeString(policy.time_in_close) : DEFAULT_TIME_IN_CLOSE,
    timeOutOpen: policy?.time_out_open ? normalizeTimeString(policy.time_out_open) : null,
    timeOutClose: policy?.time_out_close ? normalizeTimeString(policy.time_out_close) : null,
  };
}

export function formatClockWindowRange(openTime?: string | null, closeTime?: string | null): string {
  const normOpen = normalizeOptionalTime(openTime);
  const normClose = normalizeOptionalTime(closeTime);
  if (normOpen && normClose) return `${formatTime12Hour(normOpen)} – ${formatTime12Hour(normClose)}`;
  if (normOpen) return `From ${formatTime12Hour(normOpen)}`;
  if (normClose) return `Until ${formatTime12Hour(normClose)}`;
  return 'Anytime';
}

export function evaluateClockWindow(
  action: 'time-in' | 'time-out',
  windows: AttendanceClockWindows,
  now = new Date()
): ClockWindowEvaluation {
  const openTime = action === 'time-in' ? windows.timeInOpen : windows.timeOutOpen;
  const closeTime = action === 'time-in' ? windows.timeInClose : windows.timeOutClose;
  const nowSeconds = timeToSeconds(manilaClockTimeString(now));
  const label = action === 'time-in' ? 'Time In' : 'Time Out';

  if (openTime && nowSeconds < timeToSeconds(openTime)) {
    return {
      allowed: false,
      status: 'before_open',
      openTime,
      closeTime,
      message: `${label} opens at ${formatTime12Hour(openTime)}.`,
    };
  }

  if (closeTime && nowSeconds >= timeToSeconds(closeTime)) {
    return {
      allowed: false,
      status: 'after_close',
      openTime,
      closeTime,
      message: `${label} closed at ${formatTime12Hour(closeTime)}.`,
    };
  }

  return {
    allowed: true,
    status: 'open',
    openTime,
    closeTime,
    message: null,
  };
}

/**
 * Authoritative punctuality evaluator:
 * Determines if a time_in on targetDate is considered 'late'.
 */
export function isAttendanceLate(
  timeIn: string | Date | null | undefined,
  targetDate: string,
  configurations?: AttendancePolicyConfiguration[]
): boolean {
  if (!timeIn) return false;

  const threshold = configurations
    ? resolveLateThreshold(configurations, targetDate)
    : DEFAULT_LATE_THRESHOLD;

  const timeString = typeof timeIn === 'string' ? timeIn : timeIn.toISOString();
  return isTimePastThreshold(timeString, threshold);
}

/**
 * Fetches all attendance policy configurations sorted by effective_from descending.
 */
export async function listAttendancePolicyConfigurations(): Promise<AttendancePolicyConfiguration[]> {
  const { data, error } = await supabase
    .from('attendance_policy_configurations')
    .select('*')
    .order('effective_from', { ascending: false });

  if (error) {
    console.error('Error fetching attendance_policy_configurations:', error);
    throw error;
  }
  return (data as AttendancePolicyConfiguration[]) ?? [];
}

/**
 * Fetches audit logs for attendance policy modifications.
 */
export async function listAttendancePolicyAudit(): Promise<AttendancePolicyAuditWithPerson[]> {
  const { data, error } = await supabase
    .from('attendance_policy_configuration_audit')
    .select('*')
    .order('changed_at', { ascending: false });

  if (error) {
    console.error('Error fetching attendance_policy_configuration_audit:', error);
    throw error;
  }

  const rows = (data as AttendancePolicyAudit[]) ?? [];
  const userIds = Array.from(
    new Set(rows.map((r) => r.changed_by).filter(Boolean) as string[])
  );

  const names = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: users, error: userError } = await supabase
      .from('users')
      .select('id, full_name')
      .in('id', userIds);

    if (!userError && users) {
      users.forEach((u: { id: string; full_name: string }) => names.set(u.id, u.full_name));
    }
  }

  return rows.map((row) => ({
    ...row,
    changedByName: row.changed_by ? names.get(row.changed_by) ?? row.changed_by : 'System',
  }));
}

/**
 * Atomically schedules a future-dated attendance policy in PostgreSQL.
 */
export async function createFutureAttendancePolicy(
  input: AttendancePolicyInput
): Promise<void> {
  const validation = validateAttendancePolicyInput(input);
  if (validation) throw new Error(validation);

  const { error } = await supabase.rpc('schedule_attendance_policy', {
    p_late_threshold: normalizeTimeString(input.lateThreshold),
    p_effective_from: input.effectiveFrom,
    p_change_reason: input.reason.trim(),
    p_time_in_open: normalizeOptionalTime(input.timeInOpen),
    p_time_in_close: normalizeOptionalTime(input.timeInClose) ?? DEFAULT_TIME_IN_CLOSE,
    p_time_out_open: normalizeOptionalTime(input.timeOutOpen),
    p_time_out_close: normalizeOptionalTime(input.timeOutClose),
  });

  if (error) throw new Error(error.message);
}

/**
 * Atomically updates Time In / Time Out clock windows on the active attendance policy.
 */
export async function updateCurrentAttendanceClockWindows(
  input: UpdateCurrentClockWindowsInput
): Promise<void> {
  const windowError = validateClockWindowsInput(input);
  if (windowError) throw new Error(windowError);
  if (!input.reason || !input.reason.trim()) {
    throw new Error('A reason is required to update clock windows.');
  }

  const { error } = await supabase.rpc('update_current_attendance_clock_windows', {
    p_time_in_open: normalizeOptionalTime(input.timeInOpen),
    p_time_in_close: normalizeOptionalTime(input.timeInClose) ?? DEFAULT_TIME_IN_CLOSE,
    p_time_out_open: normalizeOptionalTime(input.timeOutOpen),
    p_time_out_close: normalizeOptionalTime(input.timeOutClose),
    p_change_reason: input.reason.trim(),
  });

  if (error) throw new Error(error.message);
}

/**
 * Atomically cancels an unstarted future attendance policy in PostgreSQL.
 */
export async function deactivateFutureAttendancePolicy(
  policyId: string,
  reason: string
): Promise<void> {
  if (!reason.trim()) throw new Error('A reason is required to cancel a policy.');

  const { error } = await supabase.rpc('cancel_future_attendance_policy', {
    p_policy_id: policyId,
    p_change_reason: reason.trim(),
  });

  if (error) throw new Error(error.message);
}
