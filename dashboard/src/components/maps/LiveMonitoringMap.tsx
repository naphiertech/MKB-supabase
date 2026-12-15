import { useEffect, useMemo, useState, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, ZoomControl } from 'react-leaflet';
import L from 'leaflet';
import { Eye, EyeOff, Crosshair, Tag, TagsIcon, Maximize2 } from 'lucide-react';
import type { Rider, Zone } from '../../services/types';
import { buildRiderIcon } from './RiderMarker';
import { GeofenceCircle } from './GeofenceCircle';
import { MAP_TILE_LAYERS, SATELLITE_LABELS_LAYER, useMapResizeObserver } from './mapProviders';
import { reverseGeocode } from '../../lib/apiService';
import {
  hasRiderCoords,
  isRiderFresh,
  summarizeRiderCounts,
} from '../../lib/monitoring/liveMonitoringModel';
import { hasOperationalZoneGeometry } from '../../lib/geofenceUtils';

interface LiveMonitoringMapProps {
  riders: Rider[];
  zones: Zone[];
  activeZoneId?: string;
  height?: string;
  focusRiderId?: string | null;
  onMarkerClick?: (riderId: string) => void;
  compact?: boolean;
  onlineUserIds?: string[];
}

const ZAMBOANGA_CENTER: [number, number] = [6.925, 122.078];
const TILE_LAYERS = MAP_TILE_LAYERS;

function fitViewportToRidersOrZone(
  map: L.Map,
  riders: Rider[],
  zones: Zone[],
  activeZoneId?: string,
): void {
  const coords: [number, number][] = riders
    .filter(hasRiderCoords)
    .map((r) => [r.lat, r.lng]);

  if (coords.length >= 2 && typeof map.fitBounds === 'function') {
    map.fitBounds(L.latLngBounds(coords), { padding: [48, 48], maxZoom: 16 });
    return;
  }

  if (coords.length === 1) {
    map.flyTo(coords[0], 16, { duration: 0.8 });
    return;
  }

  if (activeZoneId && activeZoneId !== 'all') {
    const zone = zones.find((z) => z.id === activeZoneId);
    if (
      zone
      && zone.zone_type === 'polygon'
      && zone.polygon_coordinates
      && zone.polygon_coordinates.length >= 3
      && typeof map.fitBounds === 'function'
    ) {
      map.fitBounds(L.latLngBounds(zone.polygon_coordinates), { padding: [48, 48], maxZoom: 16 });
      return;
    }
    if (
      zone
      && hasOperationalZoneGeometry(zone)
      && (zone.center[0] !== 0 || zone.center[1] !== 0)
    ) {
      map.flyTo(zone.center, 15, { duration: 0.8 });
      return;
    }
  }

  map.flyTo(ZAMBOANGA_CENTER, 14, { duration: 0.8 });
}

function MapController({
  focusRiderId,
  riders,
  zones,
  activeZoneId,
  height
}: {
  focusRiderId?: string | null;
  riders: Rider[];
  zones: Zone[];
  activeZoneId?: string;
  height: string;
}) {
  const map = useMap();
  const prevZoneRef = useRef(activeZoneId);
  const lastFocusedRiderRef = useRef<string | null>(null);

  useEffect(() => {
    if (!focusRiderId) {
      lastFocusedRiderRef.current = null;
      return;
    }
    if (lastFocusedRiderRef.current === focusRiderId) return;
    const r = riders.find((x) => x.id === focusRiderId);
    // ponytail: preserve current map viewport if rider has no recorded location history (0,0)
    if (r && hasRiderCoords(r)) {
      lastFocusedRiderRef.current = focusRiderId;
      const currentZoom = typeof map.getZoom === 'function' ? map.getZoom() : 16;
      map.flyTo([r.lat, r.lng], Math.max(currentZoom, 16), {
        duration: 0.9
      });
    }
  }, [focusRiderId, riders, map]);

  useEffect(() => {
    if (prevZoneRef.current === activeZoneId) return;
    prevZoneRef.current = activeZoneId;
    fitViewportToRidersOrZone(map, riders, zones, activeZoneId);
  }, [activeZoneId, riders, zones, map]);

  useMapResizeObserver(height);

  return null;
}

function RiderPopupContent({
  rider,
  zoneName,
  onlineUserIds = []
}: {
  rider: Rider;
  zoneName: string;
  onlineUserIds?: string[];
}) {
  const [address, setAddress] = useState('Loading address...');

  useEffect(() => {
    let active = true;
    if (rider.lat === 0 && rider.lng === 0) {
      setAddress('No location history available');
      return;
    }
    reverseGeocode(rider.lat, rider.lng).then((addr) => {
      if (active) setAddress(addr);
    });
    return () => {
      active = false;
    };
  }, [rider.lat, rider.lng]);

  const isOnline = Boolean(
    (rider.userId && onlineUserIds.includes(rider.userId)) || onlineUserIds.includes(rider.id)
  );
  const hasCoords = hasRiderCoords(rider);
  const isFresh = isRiderFresh(rider, Date.now());
  const opStatus = rider.operationalStatus || rider.status;
  const operationalLabel =
    opStatus === 'active'
      ? 'In Zone'
      : opStatus === 'violation'
      ? 'Violation'
      : opStatus === 'idle'
      ? 'Idle'
      : opStatus;
  const statusColor =
    opStatus === 'active'
      ? '#16A34A'
      : opStatus === 'idle'
      ? '#D97706'
      : opStatus === 'violation'
      ? '#DC2626'
      : '#6B6258';

  return (
    <div style={{ minWidth: '220px', color: '#1A1410' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
        <img
          src={rider.avatar}
          alt=""
          style={{ width: '36px', height: '36px', borderRadius: '9999px', background: '#FAFAF7', border: '1px solid #EFEAE2' }}
        />
        <div>
          <div style={{ color: '#1A1410', fontWeight: 600, fontSize: '13px' }}>{rider.name}</div>
          <div style={{ color: '#6B6258', fontFamily: "'Geist Mono',monospace", fontSize: '11px' }}>{rider.riderCode}</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderTop: '1px solid #EFEAE2' }}>
        <span style={{ color: '#6B6258', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Zone</span>
        <span style={{ color: '#1A1410', fontSize: '12px' }}>{zoneName}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderTop: '1px solid #EFEAE2' }}>
        <span style={{ color: '#6B6258', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Presence</span>
        <span style={{ color: isOnline ? '#16A34A' : '#6B6258', fontSize: '12px', fontWeight: 600 }}>
          {isOnline ? 'Online' : 'Offline'}
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderTop: '1px solid #EFEAE2' }}>
        <span style={{ color: '#6B6258', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Tracking</span>
        <span style={{ color: isFresh ? '#16A34A' : hasCoords ? '#D97706' : '#6B6258', fontSize: '12px', fontWeight: 600 }}>
          {isFresh ? 'Live' : hasCoords ? 'Stale' : 'Not Tracking'}
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderTop: '1px solid #EFEAE2' }}>
        <span style={{ color: '#6B6258', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Geofence</span>
        <span style={{ color: statusColor, fontSize: '12px', textTransform: 'capitalize', fontWeight: 600 }}>
          {operationalLabel}
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderTop: '1px solid #EFEAE2' }}>
        <span style={{ color: '#6B6258', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {isFresh ? 'Current Location' : 'Last Known Location'}
        </span>
        <span style={{ color: '#1A1410', fontSize: '11px', maxWidth: '140px', textAlign: 'right', whiteSpace: 'normal', wordBreak: 'break-word' }}>
          {address}
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderTop: '1px solid #EFEAE2' }}>
        <span style={{ color: '#6B6258', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {isFresh ? 'Coords' : 'Last Coords'}
        </span>
        <span style={{ color: '#1A1410', fontFamily: "'Geist Mono',monospace", fontSize: '11px' }}>
          {hasCoords ? `${rider.lat.toFixed(4)}, ${rider.lng.toFixed(4)}` : 'No history'}
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderTop: '1px solid #EFEAE2' }}>
        <span style={{ color: '#6B6258', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Speed</span>
        <span style={{ color: '#1A1410', fontFamily: "'Geist Mono',monospace", fontSize: '11px' }}>
          {isFresh ? `${Math.round(rider.speed)} km/h` : '—'}
        </span>
      </div>
    </div>
  );
}

export function LiveMonitoringMap({
  riders,
  zones,
  activeZoneId,
  height = '100%',
  focusRiderId,
  onMarkerClick,
  compact,
  onlineUserIds = []
}: LiveMonitoringMapProps) {
  const [showGeofences, setShowGeofences] = useState(true);
  const [showLabels, setShowLabels] = useState(false);
  const [activeLayer, setActiveLayer] = useState<'dark' | 'satellite'>('dark');
  const [tick, setTick] = useState(0);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const { counts, liveCount } = useMemo(() => {
    const summary = summarizeRiderCounts(riders, Date.now());
    return {
      counts: {
        active: summary.active,
        idle: summary.idle,
        violation: summary.violation,
        staleOrOffline: summary.stale,
      },
      liveCount: summary.live,
    };
  }, [riders, tick]);

  const tile = TILE_LAYERS[activeLayer];
  const isSatellite = activeLayer === 'satellite';

  return (
    <div
      className="relative rounded-xl overflow-hidden border border-border bg-[#0a0c12] shadow-sm"
      style={{ height }}
    >
      <MapContainer
        center={ZAMBOANGA_CENTER}
        zoom={14}
        scrollWheelZoom
        zoomControl={false}
        style={{
          height: '100%',
          width: '100%'
        }}
        ref={mapRef}
      >
        <TileLayer
          key={activeLayer}
          url={tile.url}
          attribution={tile.attribution}
          subdomains={tile.subdomains}
          maxNativeZoom={isSatellite ? 20 : 19}
          maxZoom={20}
        />

        {isSatellite && (
          <TileLayer
            key="satellite-labels"
            url={SATELLITE_LABELS_LAYER.url}
            attribution={SATELLITE_LABELS_LAYER.attribution}
            subdomains={SATELLITE_LABELS_LAYER.subdomains}
            opacity={0.9}
            zIndex={450}
            maxZoom={20}
          />
        )}

        {showGeofences &&
          zones.map((z) => (
            <GeofenceCircle key={z.id} zone={z} satelliteMode={isSatellite} />
          ))}

        {riders.map((r) => {
          if (!hasRiderCoords(r)) return null;
          const zone = zones.find((z) => z.id === r.zoneId);
          const isFresh = isRiderFresh(r, Date.now());
          return (
            <Marker
              key={r.id}
              position={[r.lat, r.lng]}
              icon={buildRiderIcon(r, {
                showLabel: showLabels,
                isFresh
              })}
              eventHandlers={{
                click: () => onMarkerClick?.(r.id)
              }}
            >
              <Popup>
                <RiderPopupContent rider={r} zoneName={zone?.name ?? '—'} onlineUserIds={onlineUserIds} />
              </Popup>
            </Marker>
          );
        })}
        <MapController
          focusRiderId={focusRiderId}
          riders={riders}
          zones={zones}
          activeZoneId={activeZoneId}
          height={height}
        />
        {!compact && <ZoomControl position="bottomright" />}
      </MapContainer>

      {/* Mobile Status Bar (<sm): compact 2-column card, clean typography, non-colliding */}
      <div className="sm:hidden map-overlay-card absolute left-3 top-3 z-[400] max-w-[calc(100%-76px)] rounded-xl border border-border bg-white/95 p-2 shadow-md backdrop-blur-md">
        <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-muted-foreground font-semibold pb-1 mb-1 border-b border-border/60">
          <span>Status</span>
          <span className="font-mono text-primary font-bold">{liveCount} Live</span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          <LegendRow color="#10B981" label="Active" count={counts.active} compact />
          <LegendRow color="#F59E0B" label="Idle" count={counts.idle} compact />
          <LegendRow
            color="#EF4444"
            label="Violation"
            count={counts.violation}
            pulse={counts.violation > 0}
            compact
          />
          <LegendRow color="#6B7280" label="Offline" count={counts.staleOrOffline} compact />
        </div>
      </div>

      {/* Desktop Status Card (sm+): full structured card */}
      <div className="hidden sm:block map-overlay-card absolute left-3 top-3 z-[400] rounded-xl border border-border bg-white/95 p-3 text-xs shadow-md backdrop-blur-md">
        <div className="flex items-center justify-between gap-3 text-[10px] uppercase tracking-[0.14em] text-muted-foreground mb-2 font-semibold border-b border-border/50 pb-1.5">
          <span>Rider Status</span>
          <span className="font-mono text-primary font-bold">{liveCount} Live</span>
        </div>
        <div className="space-y-1.5 min-w-[130px]">
          <LegendRow color="#10B981" label="Active" count={counts.active} />
          <LegendRow color="#F59E0B" label="Idle" count={counts.idle} />
          <LegendRow
            color="#EF4444"
            label="Violation"
            count={counts.violation}
            pulse={counts.violation > 0}
          />
          <LegendRow color="#6B7280" label="Stale / Offline" count={counts.staleOrOffline} />
        </div>
      </div>

      {/* Controls (top-right) */}
      <div className="absolute top-3 right-3 z-[400] flex flex-col gap-1.5 items-end">
        <button
          onClick={() =>
            mapRef.current?.flyTo(ZAMBOANGA_CENTER, 14, {
              duration: 0.8
            })
          }
          className="map-control-button rounded-md bg-white border border-border text-foreground hover:text-primary hover:border-primary/30 shadow-md flex items-center justify-center transition cursor-pointer"
          aria-label="Recenter"
          title="Recenter"
        >
          <Crosshair className="w-4 h-4" />
        </button>
        <button
          onClick={() =>
            mapRef.current && fitViewportToRidersOrZone(mapRef.current, riders, zones, activeZoneId)
          }
          className="map-control-button rounded-md bg-white border border-border text-foreground hover:text-primary hover:border-primary/30 shadow-md flex items-center justify-center transition cursor-pointer"
          aria-label="Fit riders"
          title="Fit visible riders"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
        <button
          onClick={() => setShowGeofences((v) => !v)}
          className={`map-control-button rounded-md border shadow-md flex items-center justify-center transition cursor-pointer ${
            showGeofences ? 'bg-accent border-primary/40 text-primary' : 'bg-white border-border text-muted-foreground hover:text-foreground'
          }`}
          aria-label="Toggle geofences"
          title="Toggle geofences"
        >
          {showGeofences ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        <button
          onClick={() => setShowLabels((v) => !v)}
          className={`map-control-button rounded-md border shadow-md flex items-center justify-center transition cursor-pointer ${
            showLabels ? 'bg-accent border-primary/40 text-primary' : 'bg-white border-border text-muted-foreground hover:text-foreground'
          }`}
          aria-label="Toggle labels"
          title="Toggle rider labels"
        >
          {showLabels ? <Tag className="w-4 h-4" /> : <TagsIcon className="w-4 h-4" />}
        </button>
        <button
          onClick={() => setActiveLayer((l) => (l === 'dark' ? 'satellite' : 'dark'))}
          className="map-control-button rounded-md bg-white border border-border px-2.5 text-foreground hover:text-primary hover:border-primary/30 shadow-md flex items-center gap-1.5 transition text-xs font-medium cursor-pointer"
          aria-label={isSatellite ? 'Switch to default map' : 'Switch to satellite map'}
          title={isSatellite ? 'Switch to default map' : 'Switch to satellite map'}
        >
          <span aria-hidden="true">{isSatellite ? '🗺' : '🛰'}</span>
          <span className="hidden sm:inline">{isSatellite ? 'Default' : 'Satellite'}</span>
        </button>
      </div>

      {/* Mini stat (bottom-left) */}
      <div className="map-tracking-pill absolute bottom-3 left-3 z-[400] flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg border border-border bg-white/95 px-3 py-2 shadow-lg backdrop-blur-md">
        <span className="relative flex w-2 h-2">
          {liveCount > 0 ? (
            <>
              <span className="absolute inline-flex h-full w-full rounded-full bg-primary opacity-75 animate-ping" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
            </>
          ) : (
            <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-400" />
          )}
        </span>
        <span className="min-w-0 truncate text-xs text-foreground font-mono">
          Tracking {liveCount} {liveCount === 1 ? 'rider' : 'riders'} · Map refreshed {tick % 3 + 1}s ago
        </span>
      </div>
    </div>
  );
}

function LegendRow({
  color,
  label,
  count,
  pulse,
  compact
}: {
  color: string;
  label: string;
  count: number;
  pulse?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={`flex items-center gap-1.5 ${compact ? 'min-w-0' : 'min-w-[120px]'}`}>
      <span
        className={`w-2 h-2 shrink-0 rounded-full ${pulse ? 'animate-pulse' : ''}`}
        style={{
          background: color
        }}
      />
      <span className="text-foreground truncate font-medium text-[11px] sm:text-xs">{label}</span>
      <span className="ml-auto font-mono text-muted-foreground tabular-nums font-semibold text-[11px] sm:text-xs">
        {count}
      </span>
    </div>
  );
}
