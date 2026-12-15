import { previousPeriodRange, type AttendanceAnalyticsLog, type ParcelReportRow, type ReportsFilters } from '../../lib/reportsAnalytics';
import { getAttendanceLogs } from '../attendance/attendanceService';
import { listAttendanceContext, type AttendanceContextLog } from '../attendance/attendanceContextService';
import { getViolationsForReport } from '../monitoring/monitoringService';
import { enrichAttendanceWithHistoricalZones } from '../attendance/historicalAttendanceContext';
import type { AttendanceLog, ViolationEvent } from '../types';
import { supabase } from '../../lib/supabaseClient';

export interface ReportsDataSet {
  currentLogs: AttendanceAnalyticsLog[];
  previousLogs: AttendanceAnalyticsLog[];
  currentViolations: ViolationEvent[];
  previousViolations: ViolationEvent[];
  currentParcels: ParcelReportRow[];
}

interface RawParcelHotspotRow {
  date: string;
  rider_id: string;
  hub_id: string | null;
  parcels: number | null;
  heavy_parcels: number | null;
  failed_parcels: number | null;
  returned_parcels: number | null;
  hubs?: { name: string } | Array<{ name: string }> | null;
  riders?: {
    zone_id: string | null;
    zones?: { name: string } | Array<{ name: string }> | null;
  } | Array<{
    zone_id: string | null;
    zones?: { name: string } | Array<{ name: string }> | null;
  }> | null;
}

export async function getParcelHotspotRows(filters: ReportsFilters): Promise<ParcelReportRow[]> {
  try {
    let query = supabase
      .from('parcel_logs')
      .select('date, rider_id, hub_id, parcels, heavy_parcels, failed_parcels, returned_parcels, hubs(name), riders(zone_id, zones(name))')
      .gte('date', filters.from)
      .lte('date', filters.to);

    if (filters.hubId) {
      query = query.eq('hub_id', filters.hubId);
    }

    const { data, error } = await query;
    if (error || !data) {
      if (error) console.warn('[Reports] Parcel hotspot query skipped:', error);
      return [];
    }

    const mapped = (data as unknown as RawParcelHotspotRow[]).map(row => {
      const hub = Array.isArray(row.hubs) ? row.hubs[0] : row.hubs;
      const rider = Array.isArray(row.riders) ? row.riders[0] : row.riders;
      const zone = rider ? (Array.isArray(rider.zones) ? rider.zones[0] : rider.zones) : null;
      return {
        date: row.date,
        riderId: row.rider_id,
        zoneId: rider?.zone_id ?? 'unassigned',
        zoneName: zone?.name ?? 'Unassigned Zone',
        hubId: row.hub_id ?? null,
        hubName: hub?.name ?? 'Unknown Hub',
        delivered: (row.parcels ?? 0) + (row.heavy_parcels ?? 0),
        failed: row.failed_parcels ?? 0,
        returned: row.returned_parcels ?? 0,
      };
    });

    return filters.zoneId === 'all'
      ? mapped
      : mapped.filter(row => row.zoneId === filters.zoneId);
  } catch (err) {
    console.warn('[Reports] Failed to load parcel hotspot rows:', err);
    return [];
  }
}

export async function loadReportsData(filters: ReportsFilters, includeAttendanceContext = false): Promise<ReportsDataSet> {
  const previous = previousPeriodRange(filters.from, filters.to);
  const zoneId = filters.zoneId === 'all' ? undefined : filters.zoneId;
  const zoneIds = zoneId ? [zoneId] : [];
  const attendanceOptions = { finalizeDaily: false, throwOnError: true, includeEvents: false } as const;

  const [rawCurrentLogs, rawPreviousLogs, currentViolations, previousViolations, currentParcels] = await Promise.all([
    getAttendanceLogs({ dateFrom: filters.from, dateTo: filters.to }, attendanceOptions),
    getAttendanceLogs({ dateFrom: previous.from, dateTo: previous.to }, attendanceOptions),
    getViolationsForReport({ from: filters.from, to: filters.to, zoneIds }),
    getViolationsForReport({ from: previous.from, to: previous.to, zoneIds }),
    getParcelHotspotRows(filters),
  ]);

  const [currentContext, previousContext] = includeAttendanceContext
    ? await Promise.all([
        listAttendanceContext({ fromDate: filters.from, toDate: filters.to }),
        listAttendanceContext({ fromDate: previous.from, toDate: previous.to }),
      ])
    : [[], []] as [AttendanceContextLog[], AttendanceContextLog[]];

  const mergeContext = (logs: AttendanceLog[], contextRows: AttendanceContextLog[]) => {
    const contextByKey = new Map(contextRows.map(row => [`${row.riderId}:${row.date}`, row]));
    return logs.map(log => {
      const context = contextByKey.get(`${log.riderId}:${log.date}`);
      return context ? { ...log, effectiveStatus: context.status, contextCode: context.contextCode } : log;
    });
  };
  const contextualLogs: AttendanceAnalyticsLog[] = [
    ...mergeContext(rawCurrentLogs, currentContext),
    ...mergeContext(rawPreviousLogs, previousContext),
  ];
  const enriched = await enrichAttendanceWithHistoricalZones(contextualLogs) as AttendanceAnalyticsLog[];
  const currentLogs = enriched.slice(0, rawCurrentLogs.length).filter(log => !zoneId || log.zoneId === zoneId);
  const previousLogs = enriched.slice(rawCurrentLogs.length).filter(log => !zoneId || log.zoneId === zoneId);

  return { currentLogs, previousLogs, currentViolations, previousViolations, currentParcels };
}