import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAvailableRouteDatesForRider,
  getRouteForRider,
  sanitizeRoutePoints,
} from './routeService';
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

  describe('sanitizeRoutePoints outlier and jitter filtering', () => {
    it('drops impossible-speed ocean teleport spikes while keeping valid road travel', () => {
      const cleaned = sanitizeRoutePoints([
        { lat: 6.9134, lng: 122.0588, speed: 0, timestamp: '2026-12-14T13:50:00+08:00' },
        // ~1.5 km into the ocean in 10 seconds (~540 km/h) -> dropped
        { lat: 6.9000, lng: 122.0588, speed: 0, timestamp: '2026-12-14T13:50:10+08:00' },
        // Legitimate 1.0 km travel over 120 seconds (30 km/h) -> kept
        { lat: 6.9224, lng: 122.0588, speed: 30, timestamp: '2026-12-14T13:52:10+08:00' },
      ]);

      expect(cleaned.map((p) => p.lat)).toEqual([6.9134, 6.9224]);
    });

    it('drops an isolated cold-start leading teleport spike before a valid trail', () => {
      const cleaned = sanitizeRoutePoints([
        // Cold-start ocean glitch 1.5 km away just seconds before valid cluster
        { lat: 6.9000, lng: 122.0588, speed: 0, timestamp: '2026-12-14T13:50:00+08:00' },
        { lat: 6.9134, lng: 122.0588, speed: 12, timestamp: '2026-12-14T13:50:05+08:00' },
        { lat: 6.9139, lng: 122.0590, speed: 18, timestamp: '2026-12-14T13:50:20+08:00' },
      ]);

      expect(cleaned.map((p) => p.lat)).toEqual([6.9134, 6.9139]);
    });

    it('drops slower starburst bounce-back spikes that return to the anchor point', () => {
      const cleaned = sanitizeRoutePoints([
        { lat: 6.9134, lng: 122.0588, speed: 0, timestamp: '2026-12-14T14:00:00+08:00' },
        // 800m jump over 60s (~48 km/h) that snaps straight back
        { lat: 6.9062, lng: 122.0588, speed: 0, timestamp: '2026-12-14T14:01:00+08:00' },
        { lat: 6.91345, lng: 122.05885, speed: 0, timestamp: '2026-12-14T14:02:00+08:00' },
      ]);

      expect(cleaned).toHaveLength(2);
      expect(cleaned[0].lat).toBe(6.9134);
      expect(cleaned[1].lat).toBe(6.91345);
    });

    it('collapses sub-12m stationary jitter while preserving first and last timestamps', () => {
      const cleaned = sanitizeRoutePoints([
        { lat: 6.9134, lng: 122.0588, speed: 0, timestamp: '2026-12-14T14:00:00+08:00' },
        { lat: 6.91342, lng: 122.05882, speed: 0, timestamp: '2026-12-14T14:05:00+08:00' },
        { lat: 6.91341, lng: 122.05879, speed: 0, timestamp: '2026-12-14T14:10:00+08:00' },
        { lat: 6.91343, lng: 122.05881, speed: 0, timestamp: '2026-12-14T15:00:00+08:00' },
      ]);

      expect(cleaned).toHaveLength(2);
      expect(cleaned[0].timestamp).toBe('2026-12-14T14:00:00+08:00');
      expect(cleaned[1].timestamp).toBe('2026-12-14T15:00:00+08:00');
    });
  });
});
