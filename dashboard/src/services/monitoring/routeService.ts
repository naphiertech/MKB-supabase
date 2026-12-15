import { supabase } from '../../lib/supabaseClient';
import { RoutePoint } from '../types';
import { haversine } from '../../lib/geofenceUtils';

export type { RoutePoint };

export interface RouteStats {
  totalDistanceKm: number;
  durationMinutes: number;
  averageSpeedKph: number;
  pointCount: number;
  startTime: string;
  currentTime: string;
}

export interface RouteTrailDateOption {
  date: string;
  pointCount: number;
}

interface DbRiderLocationRow {
  lat: number;
  lng: number;
  speed: number | null;
  recorded_at: string;
}

const ROUTE_PAGE_SIZE = 1000;
const MAX_ROUTE_LOOKBACK_PAGES = 10;
const MAX_REASONABLE_SPEED_KPH = 120;
const MIN_TELEPORT_DISTANCE_M = 120;
const SPIKE_BOUNCE_DISTANCE_M = 150;
const SPIKE_RETURN_RATIO = 0.35;
const JITTER_DEADBAND_M = 12;

function isValidRouteCoordinate(point: RoutePoint): boolean {
  return (
    Number.isFinite(point.lat)
    && Number.isFinite(point.lng)
    && (point.lat !== 0 || point.lng !== 0)
    && Math.abs(point.lat) <= 90
    && Math.abs(point.lng) <= 180
  );
}

function isTeleportJump(a: RoutePoint, b: RoutePoint): boolean {
  const distanceM = haversine(a.lat, a.lng, b.lat, b.lng);
  if (distanceM <= MIN_TELEPORT_DISTANCE_M) return false;
  const aMs = Date.parse(a.timestamp);
  const bMs = Date.parse(b.timestamp);
  if (!Number.isFinite(aMs) || !Number.isFinite(bMs)) return false;
  const dtSec = Math.max(1, Math.abs(bMs - aMs) / 1000);
  return (distanceM / dtSec) * 3.6 > MAX_REASONABLE_SPEED_KPH;
}

export function sanitizeRoutePoints(rawPoints: RoutePoint[]): RoutePoint[] {
  let candidates = rawPoints.filter(isValidRouteCoordinate);
  if (candidates.length <= 1) return candidates;

  if (
    candidates.length >= 3
    && isTeleportJump(candidates[0], candidates[1])
    && isTeleportJump(candidates[0], candidates[2])
    && !isTeleportJump(candidates[1], candidates[2])
  ) {
    candidates = candidates.slice(1);
  }

  const speedFiltered: RoutePoint[] = [candidates[0]];
  for (let i = 1; i < candidates.length; i += 1) {
    const prev = speedFiltered[speedFiltered.length - 1];
    if (!isTeleportJump(prev, candidates[i])) {
      speedFiltered.push(candidates[i]);
    }
  }

  let bounceFiltered = speedFiltered;
  for (let pass = 0; pass < 2; pass += 1) {
    if (bounceFiltered.length < 3) break;
    const next: RoutePoint[] = [bounceFiltered[0]];
    for (let i = 1; i < bounceFiltered.length - 1; i += 1) {
      const prev = next[next.length - 1];
      const curr = bounceFiltered[i];
      const upcoming = bounceFiltered[i + 1];
      const distAB = haversine(prev.lat, prev.lng, curr.lat, curr.lng);
      const distBC = haversine(curr.lat, curr.lng, upcoming.lat, upcoming.lng);
      const distAC = haversine(prev.lat, prev.lng, upcoming.lat, upcoming.lng);
      if (
        distAB > SPIKE_BOUNCE_DISTANCE_M
        && distBC > SPIKE_BOUNCE_DISTANCE_M
        && distAC < Math.min(distAB, distBC) * SPIKE_RETURN_RATIO
      ) {
        continue;
      }
      next.push(curr);
    }
    next.push(bounceFiltered[bounceFiltered.length - 1]);
    bounceFiltered = next;
  }

  if (bounceFiltered.length <= 2) return bounceFiltered;

  const deduped: RoutePoint[] = [bounceFiltered[0]];
  for (let i = 1; i < bounceFiltered.length - 1; i += 1) {
    const lastKept = deduped[deduped.length - 1];
    if (haversine(lastKept.lat, lastKept.lng, bounceFiltered[i].lat, bounceFiltered[i].lng) >= JITTER_DEADBAND_M) {
      deduped.push(bounceFiltered[i]);
    }
  }
  deduped.push(bounceFiltered[bounceFiltered.length - 1]);
  return deduped;
}

export function formatManilaDateKey(value: string | Date): string | null {
  const parsed = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);
}

export async function getAvailableRouteDatesForRider(
  riderId: string,
  lookbackDays = 30,
): Promise<RouteTrailDateOption[]> {
  if (!riderId) return [];
  const sinceIso = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000).toISOString();
  const countsByDate = new Map<string, number>();

  for (let page = 0; page < MAX_ROUTE_LOOKBACK_PAGES; page += 1) {
    const from = page * ROUTE_PAGE_SIZE;
    const to = from + ROUTE_PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from('rider_locations')
      .select('recorded_at')
      .eq('rider_id', riderId)
      .gte('recorded_at', sinceIso)
      .order('recorded_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('Error fetching available route dates:', error);
      throw error;
    }

    const rows = (data || []) as Array<{ recorded_at: string }>;
    for (const row of rows) {
      const dateKey = formatManilaDateKey(row.recorded_at);
      if (!dateKey) continue;
      countsByDate.set(dateKey, (countsByDate.get(dateKey) ?? 0) + 1);
    }

    if (rows.length < ROUTE_PAGE_SIZE) break;
  }

  return Array.from(countsByDate.entries())
    .filter(([, pointCount]) => pointCount >= 2)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, pointCount]) => ({ date, pointCount }));
}

export const getRouteForRider = async (
  riderId: string,
  date?: string
): Promise<RoutePoint[]> => {
  const targetDate = date ?? (formatManilaDateKey(new Date()) || new Date().toISOString().slice(0, 10));

  const { data, error } = await supabase
    .from('rider_locations')
    .select('lat, lng, speed, recorded_at')
    .eq('rider_id', riderId)
    .gte('recorded_at', `${targetDate}T00:00:00+08:00`)
    .lte('recorded_at', `${targetDate}T23:59:59+08:00`)
    .order('recorded_at', { ascending: true });

  if (error) {
    console.error('Error fetching rider route for playback:', error);
    return [];
  }

  // Map recorded_at to the timestamp field required by frontend components
  return sanitizeRoutePoints(
    (data || []).map((row: DbRiderLocationRow) => ({
      lat: row.lat,
      lng: row.lng,
      speed: row.speed || 0,
      timestamp: row.recorded_at
    })),
  );
};

export const computeRouteStats = (
  points: RoutePoint[]
): RouteStats | null => {
  if (points.length < 2) return null;

  let totalDistance = 0;
  for (let i = 1; i < points.length; i++) {
    totalDistance += haversine(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
  }

  const start = new Date(points[0].timestamp);
  const end = new Date(points[points.length - 1].timestamp);
  const durationMinutes = Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / 60000)
  );

  const totalDistanceKm = parseFloat((totalDistance / 1000).toFixed(2));
  const averageSpeedKph = parseFloat(
    ((totalDistanceKm / durationMinutes) * 60).toFixed(1)
  );

  return {
    totalDistanceKm,
    durationMinutes,
    averageSpeedKph,
    pointCount: points.length,
    startTime: points[0].timestamp,
    currentTime: points[points.length - 1].timestamp,
  };
};

export const getRouteSummaryFromBackend = async (
  riderId: string,
  date?: string
): Promise<RouteStats | null> => {
  try {
    const { data, error } = await supabase.rpc('get_rider_route_summary', {
      p_rider_id: riderId,
      p_date: date || new Date().toISOString().slice(0, 10)
    });

    if (error || !data || !data.point_count || data.point_count < 2) {
      return null;
    }

    return {
      totalDistanceKm: data.total_distance_km || 0,
      durationMinutes: data.duration_minutes || 0,
      averageSpeedKph: data.avg_speed_kph || 0,
      pointCount: data.point_count || 0,
      startTime: data.start_time || '',
      currentTime: data.end_time || ''
    };
  } catch (err) {
    console.error('Error executing get_rider_route_summary RPC:', err);
    return null;
  }
};
