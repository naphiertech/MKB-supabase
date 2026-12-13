import { supabase } from '../../lib/supabaseClient';
import { getLocalDateString } from '../attendance/attendanceService';

export interface ParcelRateContext {
  id: string;
  earlyStandardRate: number;
  regularStandardRate: number;
  lateStandardRate: number;
  heavyParcelRate: number;
  regularHeavyRate?: number | null;
  lateHeavyRate?: number | null;
  heavyThresholdKg: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
}

export interface ParcelOperationalMetrics {
  totalDelivered: number;
  totalHandled: number;
  deliverySuccessRate: number;
  standardEarnings: number;
  heavyEarnings: number;
  dailyGross: number;
}

export function validateParcelCount(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative whole number.`);
  }
}

export function validateParcelWorkDate(date: string, today = getLocalDateString()): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error('Select a valid work date.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  const isRealCalendarDate =
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
  if (!isRealCalendarDate || date > today) {
    throw new Error('Select a valid work date that is not in the future.');
  }
}

export function calculateParcelOperationalMetrics(input: {
  standardDelivered: number;
  heavyDelivered: number;
  failed: number;
  returned: number;
  standardRate: number;
  heavyRate: number;
}): ParcelOperationalMetrics {
  validateParcelCount(input.standardDelivered, 'Standard Delivered');
  validateParcelCount(input.heavyDelivered, 'Heavy Delivered');
  validateParcelCount(input.failed, 'Failed');
  validateParcelCount(input.returned, 'Returned');
  const totalDelivered = input.standardDelivered + input.heavyDelivered;
  const totalHandled = totalDelivered + input.failed + input.returned;
  const standardEarnings = input.standardDelivered * input.standardRate;
  const heavyEarnings = input.heavyDelivered * input.heavyRate;
  return {
    totalDelivered,
    totalHandled,
    deliverySuccessRate: totalHandled > 0 ? Math.round((totalDelivered / totalHandled) * 1000) / 10 : 0,
    standardEarnings,
    heavyEarnings,
    dailyGross: standardEarnings + heavyEarnings,
  };
}

function timeInSeconds(rawTimeIn: string | null | undefined): number | null {
  if (!rawTimeIn) return null;
  const timeOnly = rawTimeIn.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeOnly) {
    const hours = Number(timeOnly[1]);
    const minutes = Number(timeOnly[2]);
    const seconds = timeOnly[3] ? Number(timeOnly[3]) : 0;
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
    return hours * 3600 + minutes * 60 + seconds;
  }
  const value = new Date(rawTimeIn);
  if (Number.isNaN(value.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(value);
  const hour = Number(parts.find(part => part.type === 'hour')?.value);
  const minute = Number(parts.find(part => part.type === 'minute')?.value);
  const second = Number(parts.find(part => part.type === 'second')?.value);
  return Number.isFinite(hour) && Number.isFinite(minute) && Number.isFinite(second)
    ? hour * 3600 + minute * 60 + second
    : null;
}

export function resolveStandardRateForTimeIn(rate: ParcelRateContext, rawTimeIn: string | null | undefined): number | null {
  const seconds = timeInSeconds(rawTimeIn);
  if (seconds === null) return null;
  if (seconds <= 8 * 3600) return rate.earlyStandardRate;
  if (seconds <= 9 * 3600) return rate.regularStandardRate;
  return rate.lateStandardRate;
}

export function resolveHeavyRateForTimeIn(rate: ParcelRateContext, rawTimeIn: string | null | undefined): number | null {
  const seconds = timeInSeconds(rawTimeIn);
  if (seconds === null) return null;
  const regular = rate.regularHeavyRate ?? rate.heavyParcelRate;
  const late = rate.lateHeavyRate ?? rate.heavyParcelRate;
  if (seconds <= 8 * 3600) return rate.heavyParcelRate;
  if (seconds <= 9 * 3600) return regular;
  return late;
}

export function resolveRateTierInfo(rate: ParcelRateContext, rawTimeIn: string | null | undefined): {
  rate: number | null;
  tier: 'early' | 'regular' | 'late' | 'missing';
  label: string;
} {
  const seconds = timeInSeconds(rawTimeIn);
  if (seconds === null) {
    return { rate: null, tier: 'missing', label: 'Missing Attendance' };
  }
  if (seconds <= 8 * 3600) {
    return { rate: rate.earlyStandardRate, tier: 'early', label: 'Early Standard' };
  }
  if (seconds <= 9 * 3600) {
    return { rate: rate.regularStandardRate, tier: 'regular', label: 'Regular Standard' };
  }
  return { rate: rate.lateStandardRate, tier: 'late', label: 'Late Standard' };
}

export async function getParcelRateContextForDate(date: string): Promise<ParcelRateContext> {
  validateParcelWorkDate(date);
  const { data, error } = await supabase
    .from('parcel_rate_configurations')
    .select('id, early_standard_rate, regular_standard_rate, late_standard_rate, heavy_parcel_rate, regular_heavy_rate, late_heavy_rate, heavy_threshold_kg, effective_from, effective_until')
    .eq('active', true)
    .lte('effective_from', date)
    .or(`effective_until.is.null,effective_until.gte.${date}`)
    .order('effective_from', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(`No active parcel rate configuration exists for ${date}.`);
  const record = data as Record<string, unknown>;
  return {
    id: data.id,
    earlyStandardRate: Number(data.early_standard_rate),
    regularStandardRate: Number(data.regular_standard_rate),
    lateStandardRate: Number(data.late_standard_rate),
    heavyParcelRate: Number(data.heavy_parcel_rate),
    regularHeavyRate: Number(record.regular_heavy_rate ?? data.heavy_parcel_rate),
    lateHeavyRate: Number(record.late_heavy_rate ?? data.heavy_parcel_rate),
    heavyThresholdKg: Number(data.heavy_threshold_kg),
    effectiveFrom: data.effective_from,
    effectiveUntil: data.effective_until,
  };
}
