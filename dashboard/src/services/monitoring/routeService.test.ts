import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAvailableRouteDatesForRider, getRouteForRider } from './routeService';
import { supabase } from '../../lib/supabaseClient';

const supabaseMocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('../../lib/supabaseClient', () => ({
  supabase: {
    from: supabaseMocks.from,
  },
}));

describe('routeService historical trail dates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('aggregates recorded locations by Manila date, filters out single-point days, and orders newest first', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({
        data: [
          // Dec 15 Manila (17:00 UTC Dec 14 is 01:00 Dec 15 Manila) -> 1 point only (excluded)
          { recorded_at: '2026-12-14T17:00:00.000Z' },
          // Dec 14 Manila -> 3 points
          { recorded_at: '2026-12-14T15:59:59.000Z' },
          { recorded_at: '2026-12-14T08:00:00+08:00' },
          { recorded_at: '2026-12-14T06:30:00+08:00' },
          // Dec 12 Manila -> 2 points
          { recorded_at: '2026-12-12T10:00:00+08:00' },
          { recorded_at: '2026-12-12T09:00:00+08:00' },
        ],
        error: null,
      }),
    };
    vi.mocked(supabase.from).mockReturnValue(query as never);

    const dates = await getAvailableRouteDatesForRider('rider-1', 30);

    expect(supabase.from).toHaveBeenCalledWith('rider_locations');
    expect(query.eq).toHaveBeenCalledWith('rider_id', 'rider-1');
    expect(dates).toEqual([
      { date: '2026-12-14', pointCount: 3 },
      { date: '2026-12-12', pointCount: 2 },
    ]);
  });

  it('queries rider_locations using Manila day bounds for a chosen date', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      lte: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: [
          { lat: 6.91, lng: 122.05, speed: 15, recorded_at: '2026-12-14T09:00:00+08:00' },
          { lat: 6.92, lng: 122.06, speed: 20, recorded_at: '2026-12-14T09:05:00+08:00' },
        ],
        error: null,
      }),
    };
    vi.mocked(supabase.from).mockReturnValue(query as never);

    const points = await getRouteForRider('rider-1', '2026-12-14');

    expect(query.gte).toHaveBeenCalledWith('recorded_at', '2026-12-14T00:00:00+08:00');
    expect(query.lte).toHaveBeenCalledWith('recorded_at', '2026-12-14T23:59:59+08:00');
    expect(points).toEqual([
      { lat: 6.91, lng: 122.05, speed: 15, timestamp: '2026-12-14T09:00:00+08:00' },
      { lat: 6.92, lng: 122.06, speed: 20, timestamp: '2026-12-14T09:05:00+08:00' },
    ]);
  });
});
