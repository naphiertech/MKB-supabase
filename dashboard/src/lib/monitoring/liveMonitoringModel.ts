import type { Rider, Zone } from '../../services/types';

export const LIVE_PING_FRESHNESS_MS = 120_000;

export type MonitoringStatusFilter = 'all' | 'active' | 'idle' | 'violation' | 'stale';
export type RiderTrackingBucket = 'violation' | 'active' | 'idle' | 'stale' | 'no_gps';

export interface MonitoringRiderEntry {
  rider: Rider;
  zoneName: string;
  hasCoords: boolean;
  isFresh: boolean;
  bucket: RiderTrackingBucket;
}

export interface MonitoringCounts {
  all: number;
  live: number;
  active: number;
  idle: number;
  violation: number;
  stale: number;
}

export interface ZoneOption {
  id: string;
  name: string;
  count: number;
}

const BUCKET_PRIORITY: Record<RiderTrackingBucket, number> = {
  violation: 0,
  active: 1,
  idle: 2,
  stale: 3,
  no_gps: 4,
};

export function hasRiderCoords(rider: Pick<Rider, 'lat' | 'lng'>): boolean {
  return rider.lat !== 0 || rider.lng !== 0;
}

export function isRiderFresh(
  rider: Pick<Rider, 'lat' | 'lng' | 'lastPing'>,
  now: number,
): boolean {
  return hasRiderCoords(rider) && Boolean(rider.lastPing && now - rider.lastPing <= LIVE_PING_FRESHNESS_MS);
}

export function classifyRiderBucket(
  rider: Pick<Rider, 'lat' | 'lng' | 'lastPing' | 'status'>,
  now: number,
): RiderTrackingBucket {
  if (!hasRiderCoords(rider)) return 'no_gps';
  if (!isRiderFresh(rider, now)) return 'stale';
  if (rider.status === 'violation') return 'violation';
  if (rider.status === 'idle') return 'idle';
  if (rider.status === 'active') return 'active';
  return 'stale';
}

export function summarizeRiderCounts(
  riders: Pick<Rider, 'lat' | 'lng' | 'lastPing' | 'status'>[],
  now: number,
): MonitoringCounts {
  let active = 0;
  let idle = 0;
  let violation = 0;
  let stale = 0;
  let live = 0;

  for (const rider of riders) {
    const fresh = isRiderFresh(rider, now);
    if (fresh) {
      live++;
      if (rider.status === 'violation') violation++;
      else if (rider.status === 'idle') idle++;
      else active++;
    } else {
      stale++;
    }
  }

  return {
    all: riders.length,
    live,
    active,
    idle,
    violation,
    stale,
  };
}

function matchesStatusFilter(
  entry: MonitoringRiderEntry,
  statusFilter: MonitoringStatusFilter,
): boolean {
  if (statusFilter === 'all') return true;
  if (statusFilter === 'stale') return !entry.isFresh;
  return entry.isFresh && entry.rider.status === statusFilter;
}

function compareEntries(a: MonitoringRiderEntry, b: MonitoringRiderEntry): number {
  const priorityDiff = BUCKET_PRIORITY[a.bucket] - BUCKET_PRIORITY[b.bucket];
  if (priorityDiff !== 0) return priorityDiff;

  const pingDiff = (b.rider.lastPing || 0) - (a.rider.lastPing || 0);
  if (pingDiff !== 0) return pingDiff;

  return a.rider.name.localeCompare(b.rider.name);
}

export function deriveMonitoringState(input: {
  riders: Rider[];
  zones: Zone[];
  zoneFilter: string;
  statusFilter: MonitoringStatusFilter;
  searchQuery: string;
  now: number;
}): {
  entries: MonitoringRiderEntry[];
  filteredEntries: MonitoringRiderEntry[];
  filteredRiders: Rider[];
  counts: MonitoringCounts;
  zoneOptions: ZoneOption[];
} {
  const { riders, zones, zoneFilter, statusFilter, searchQuery, now } = input;
  const zoneNameById = new Map<string, string>();
  const zoneCounts = new Map<string, number>();

  for (const zone of zones) {
    zoneNameById.set(zone.id, zone.name);
    zoneCounts.set(zone.id, 0);
  }

  const entries: MonitoringRiderEntry[] = riders
    .map((rider) => {
      if (rider.zoneId && zoneCounts.has(rider.zoneId)) {
        zoneCounts.set(rider.zoneId, (zoneCounts.get(rider.zoneId) ?? 0) + 1);
      }
      return {
        rider,
        zoneName: rider.zoneId ? (zoneNameById.get(rider.zoneId) ?? '—') : '—',
        hasCoords: hasRiderCoords(rider),
        isFresh: isRiderFresh(rider, now),
        bucket: classifyRiderBucket(rider, now),
      };
    })
    .sort(compareEntries);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const scopedEntries = entries.filter((entry) => {
    if (zoneFilter !== 'all' && entry.rider.zoneId !== zoneFilter) return false;
    if (!normalizedQuery) return true;
    return (
      entry.rider.name.toLowerCase().includes(normalizedQuery)
      || entry.rider.riderCode.toLowerCase().includes(normalizedQuery)
      || entry.zoneName.toLowerCase().includes(normalizedQuery)
    );
  });

  const counts = summarizeRiderCounts(
    scopedEntries.map((entry) => entry.rider),
    now,
  );
  const filteredEntries = scopedEntries.filter((entry) => matchesStatusFilter(entry, statusFilter));
  const filteredRiders = filteredEntries.map((entry) => entry.rider);
  const zoneOptions: ZoneOption[] = zones.map((zone) => ({
    id: zone.id,
    name: zone.name,
    count: zoneCounts.get(zone.id) ?? 0,
  }));

  return {
    entries,
    filteredEntries,
    filteredRiders,
    counts,
    zoneOptions,
  };
}
