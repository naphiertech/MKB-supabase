// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveMonitoringMap } from './LiveMonitoringMap';
import { buildRiderIcon } from './RiderMarker';
import type { Rider } from '../../services/types';

const mapMocks = vi.hoisted(() => ({
  flyTo: vi.fn(),
  getZoom: vi.fn(() => 14),
  fitBounds: vi.fn(),
  invalidateSize: vi.fn(),
}));

// Mock Leaflet and React-Leaflet
vi.mock('react-leaflet', () => ({
  MapContainer: React.forwardRef<HTMLDivElement, { children: React.ReactNode }>(({ children }, ref) => (
    <div ref={ref} data-testid="map">{children}</div>
  )),
  TileLayer: () => <div data-testid="tile-layer" />,
  Marker: ({ children }: { children: React.ReactNode }) => <div data-testid="marker">{children}</div>,
  Popup: ({ children }: { children: React.ReactNode }) => <div data-testid="popup">{children}</div>,
  ZoomControl: () => <div data-testid="zoom-control" />,
  useMap: () => ({
    flyTo: mapMocks.flyTo,
    getZoom: mapMocks.getZoom,
    fitBounds: mapMocks.fitBounds,
    getContainer: () => null,
    invalidateSize: mapMocks.invalidateSize,
  }),
}));

vi.mock('./GeofenceCircle', () => ({
  GeofenceCircle: () => <div data-testid="geofence-circle" />
}));

describe('LiveMonitoringMap semantics and telemetry freshness', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    mapMocks.getZoom.mockReturnValue(14);
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  const now = Date.now();

  const freshRider: Rider = {
    id: 'rider-fresh',
    name: 'Fresh Rider',
    avatar: '',
    zoneId: 'zone-1',
    status: 'active',
    operationalStatus: 'active',
    lat: 6.9214,
    lng: 122.0790,
    speed: 25,
    shift: 'morning',
    lastPing: now - 30_000, // 30s ago (fresh)
    phone: '',
    riderCode: 'MKB-001'
  };

  const staleRider: Rider = {
    id: 'rider-stale',
    name: 'Stale Rider',
    avatar: '',
    zoneId: 'zone-1',
    status: 'offline',
    operationalStatus: 'active', // Geofence DB status might have been active 2 days ago
    lat: 6.9214,
    lng: 122.0790,
    speed: 0,
    shift: 'morning',
    lastPing: now - (2 * 24 * 60 * 60 * 1000), // 2 days ago
    phone: '',
    riderCode: 'MKB-002'
  };

  it('buildRiderIcon assigns class "offline" when rider is stale or offline', () => {
    const freshIcon = buildRiderIcon(freshRider, { isFresh: true });
    expect(freshIcon.options.html).toContain('ar-rider-pin active');

    const staleIcon = buildRiderIcon(staleRider, { isFresh: false });
    expect(staleIcon.options.html).toContain('ar-rider-pin offline');
  });

  it('bottom pill tracks 0 riders when only stale rider is present and separates map refreshed label', () => {
    act(() => {
      root.render(
        <LiveMonitoringMap
          riders={[staleRider]}
          zones={[]}
          onlineUserIds={[]}
        />
      );
    });

    const pill = container.querySelector('.map-tracking-pill');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toMatch(/Tracking 0 riders · Map refreshed \ds ago/);
  });

  it('bottom pill tracks 1 rider when one fresh rider and one stale rider are present', () => {
    act(() => {
      root.render(
        <LiveMonitoringMap
          riders={[freshRider, staleRider]}
          zones={[]}
          onlineUserIds={[]}
        />
      );
    });

    const pill = container.querySelector('.map-tracking-pill');
    expect(pill?.textContent).toMatch(/Tracking 1 rider · Map refreshed \ds ago/);
  });

  it('preserves deeper user zoom on rider click and skips re-flying during background rider updates', () => {
    mapMocks.getZoom.mockReturnValue(18);
    act(() => {
      root.render(
        <LiveMonitoringMap
          riders={[freshRider, staleRider]}
          zones={[]}
          focusRiderId={freshRider.id}
          onlineUserIds={[]}
        />
      );
    });

    expect(mapMocks.flyTo).toHaveBeenCalledTimes(1);
    expect(mapMocks.flyTo).toHaveBeenLastCalledWith(
      [freshRider.lat, freshRider.lng],
      18,
      { duration: 0.9 },
    );

    // Simulated live telemetry update while same rider remains focused
    act(() => {
      root.render(
        <LiveMonitoringMap
          riders={[{ ...freshRider, speed: 30 }, staleRider]}
          zones={[]}
          focusRiderId={freshRider.id}
          onlineUserIds={[]}
        />
      );
    });
    expect(mapMocks.flyTo).toHaveBeenCalledTimes(1);

    // Selecting another rider when zoomed out (13) zooms cleanly in to 16
    mapMocks.getZoom.mockReturnValue(13);
    act(() => {
      root.render(
        <LiveMonitoringMap
          riders={[freshRider, staleRider]}
          zones={[]}
          focusRiderId={staleRider.id}
          onlineUserIds={[]}
        />
      );
    });
    expect(mapMocks.flyTo).toHaveBeenCalledTimes(2);
    expect(mapMocks.flyTo).toHaveBeenLastCalledWith(
      [staleRider.lat, staleRider.lng],
      16,
      { duration: 0.9 },
    );
  });
});
