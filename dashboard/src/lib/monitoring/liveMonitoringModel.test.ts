import { describe, expect, it } from 'vitest';
import type { Rider, Zone } from '../../services/types';
import {
  LIVE_PING_FRESHNESS_MS,
  classifyRiderBucket,
  deriveMonitoringState,
  hasRiderCoords,
  isRiderFresh,
  summarizeRiderCounts,
} from './liveMonitoringModel';

const NOW = 1_765_000_000_000;

function makeRider(overrides: Partial<Rider>): Rider {
  return {
    id: 'r-default',
    name: 'Rider Default',
    avatar: '',
    zoneId: 'z-1',
    status: 'active',
    lat: 6.9214,
    lng: 122.079,
    speed: 18,
    shift: 'morning',
    lastPing: NOW - 15_000,
    phone: '',
    riderCode: 'MKB-000',
    ...overrides,
  };
}

const ZONES: Zone[] = [
  { id: 'z-1', name: 'Santa Maria, San Roque', center: [6.93, 122.07], radius: 500, color: '#b85a00' },
  { id: 'z-2', name: 'Guiwan, Putik', center: [6.92, 122.09], radius: 500, color: '#0f766e' },
];

describe('liveMonitoringModel', () => {
  it('treats (0, 0) coordinates as missing and enforces the 120s freshness boundary', () => {
    expect(hasRiderCoords({ lat: 0, lng: 0 })).toBe(false);
    expect(hasRiderCoords({ lat: 6.9, lng: 0 })).toBe(true);

    const exactBoundary = makeRider({ lastPing: NOW - LIVE_PING_FRESHNESS_MS });
    const justExpired = makeRider({ lastPing: NOW - LIVE_PING_FRESHNESS_MS - 1 });
    const zeroCoords = makeRider({ lat: 0, lng: 0, lastPing: NOW - 1_000 });

    expect(isRiderFresh(exactBoundary, NOW)).toBe(true);
    expect(isRiderFresh(justExpired, NOW)).toBe(false);
    expect(isRiderFresh(zeroCoords, NOW)).toBe(false);
  });

  it('classifies tracking buckets for live, stale, and no_gps riders', () => {
    expect(classifyRiderBucket(makeRider({ status: 'violation' }), NOW)).toBe('violation');
    expect(classifyRiderBucket(makeRider({ status: 'active' }), NOW)).toBe('active');
    expect(classifyRiderBucket(makeRider({ status: 'idle' }), NOW)).toBe('idle');
    expect(classifyRiderBucket(makeRider({ status: 'offline', lastPing: NOW - 10_000 }), NOW)).toBe('stale');
    expect(classifyRiderBucket(makeRider({ status: 'active', lastPing: NOW - 180_000 }), NOW)).toBe('stale');
    expect(classifyRiderBucket(makeRider({ lat: 0, lng: 0, lastPing: 0 }), NOW)).toBe('no_gps');
  });

  it('summarizes counts consistently for live vs stale/offline riders', () => {
    const counts = summarizeRiderCounts(
      [
        makeRider({ id: '1', status: 'active' }),
        makeRider({ id: '2', status: 'idle' }),
        makeRider({ id: '3', status: 'violation' }),
        makeRider({ id: '4', status: 'active', lastPing: NOW - 240_000 }),
        makeRider({ id: '5', lat: 0, lng: 0, lastPing: 0, status: 'offline' }),
      ],
      NOW,
    );

    expect(counts).toEqual({
      all: 5,
      live: 3,
      active: 1,
      idle: 1,
      violation: 1,
      stale: 2,
    });
  });

  it('sorts triage-first (violation -> active -> idle -> stale -> no_gps) with lastPing and name tie-breakers', () => {
    const riders = [
      makeRider({ id: 'no-gps', name: 'Zed NoGps', lat: 0, lng: 0, lastPing: 0, status: 'offline' }),
      makeRider({ id: 'stale-old', name: 'Beta Stale', lastPing: NOW - 600_000 }),
      makeRider({ id: 'stale-new', name: 'Alpha Stale', lastPing: NOW - 300_000 }),
      makeRider({ id: 'idle-1', name: 'Cara Idle', status: 'idle', lastPing: NOW - 20_000 }),
      makeRider({ id: 'active-b', name: 'Bruno Active', status: 'active', lastPing: NOW - 10_000 }),
      makeRider({ id: 'active-a', name: 'Aaron Active', status: 'active', lastPing: NOW - 10_000 }),
      makeRider({ id: 'viol-1', name: 'Victor Violation', status: 'violation', lastPing: NOW - 50_000 }),
    ];

    const state = deriveMonitoringState({
      riders,
      zones: ZONES,
      zoneFilter: 'all',
      statusFilter: 'all',
      searchQuery: '',
      now: NOW,
    });

    expect(state.filteredEntries.map((e) => e.rider.id)).toEqual([
      'viol-1',
      'active-a',
      'active-b',
      'idle-1',
      'stale-new',
      'stale-old',
      'no-gps',
    ]);
  });

  it('computes zone dropdown counts across all riders and status counts scoped to zone + search filters', () => {
    const riders = [
      makeRider({ id: 'r1', name: 'Shawn Ramos', riderCode: 'MKB-101', zoneId: 'z-1', status: 'active' }),
      makeRider({ id: 'r2', name: 'James Quinones', riderCode: 'MKB-102', zoneId: 'z-1', status: 'idle', lastPing: NOW - 300_000 }),
      makeRider({ id: 'r3', name: 'Naphier Awalie', riderCode: 'MKB-103', zoneId: 'z-2', status: 'violation' }),
    ];

    const state = deriveMonitoringState({
      riders,
      zones: ZONES,
      zoneFilter: 'z-1',
      statusFilter: 'active',
      searchQuery: 'mkb-10',
      now: NOW,
    });

    expect(state.zoneOptions).toEqual([
      { id: 'z-1', name: 'Santa Maria, San Roque', count: 2 },
      { id: 'z-2', name: 'Guiwan, Putik', count: 1 },
    ]);
    expect(state.counts).toEqual({
      all: 2,
      live: 1,
      active: 1,
      idle: 0,
      violation: 0,
      stale: 1,
    });
    expect(state.filteredRiders.map((r) => r.id)).toEqual(['r1']);
  });

  it('matches search query against zone name case-insensitively', () => {
    const riders = [
      makeRider({ id: 'r1', name: 'Shawn Ramos', riderCode: 'MKB-101', zoneId: 'z-1' }),
      makeRider({ id: 'r2', name: 'Naphier Awalie', riderCode: 'MKB-103', zoneId: 'z-2' }),
    ];

    const state = deriveMonitoringState({
      riders,
      zones: ZONES,
      zoneFilter: 'all',
      statusFilter: 'all',
      searchQuery: '  guiwan  ',
      now: NOW,
    });

    expect(state.filteredEntries).toHaveLength(1);
    expect(state.filteredEntries[0].rider.id).toBe('r2');
    expect(state.filteredEntries[0].zoneName).toBe('Guiwan, Putik');
  });
});
