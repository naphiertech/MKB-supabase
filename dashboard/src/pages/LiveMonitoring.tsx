import { useMemo, useState, ComponentType } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Filter,
  ChevronLeft,
  ChevronRight,
  Phone,
  MessageSquare,
  Flag,
  Search,
  X,
  Route,
} from 'lucide-react';
import { useRealtimeLocation } from '../hooks/useRealtimeLocation';
import { useRiderZone } from '../context/RiderZoneContext';
import { LiveMonitoringMap } from '../components/maps/LiveMonitoringMap';
import { EventTicker } from '../components/monitoring/EventTicker';
import { useNow, relativeTime } from '../hooks/useNow';
import { RouteTrailMap } from '../components/maps/RouteTrailMap';
import { Modal } from '../components/common/Modal';
import { pushToast } from '../hooks/useToast';
import { createLiveMonitoringManualFlag, phoneHref } from '../services/monitoring/liveMonitoringActions';
import {
  formatManilaDateKey,
  getAvailableRouteDatesForRider,
  getRouteForRider,
  computeRouteStats,
  RoutePoint,
  RouteStats,
  type RouteTrailDateOption,
} from '../services/monitoring/routeService';
import {
  deriveMonitoringState,
  hasRiderCoords,
  isRiderFresh,
  type MonitoringStatusFilter,
  type RiderTrackingBucket,
} from '../lib/monitoring/liveMonitoringModel';

interface LiveMonitoringProps {
  onlineUserIds?: string[];
}

const BUCKET_META: Record<RiderTrackingBucket, { ring: string; badge: string; label: string }> = {
  violation: {
    ring: 'ring-red-500/70',
    badge: 'bg-red-50 text-red-700 border-red-200',
    label: 'Violation',
  },
  active: {
    ring: 'ring-emerald-500/70',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    label: 'Live',
  },
  idle: {
    ring: 'ring-amber-500/70',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    label: 'Idle',
  },
  stale: {
    ring: 'ring-slate-300',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    label: 'Stale',
  },
  no_gps: {
    ring: 'ring-slate-200',
    badge: 'bg-slate-50 text-slate-500 border-slate-200',
    label: 'No GPS',
  },
};

function formatRouteDateOption(option: RouteTrailDateOption, todayKey: string | null): string {
  const parsed = new Date(`${option.date}T00:00:00+08:00`);
  const dateLabel = Number.isFinite(parsed.getTime())
    ? new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(parsed)
    : option.date;
  const todaySuffix = todayKey === option.date ? ' (Today)' : '';
  return `${dateLabel}${todaySuffix} · ${option.pointCount} pts`;
}

export function LiveMonitoring({ onlineUserIds = [] }: LiveMonitoringProps) {
  const { riders, violations } = useRealtimeLocation();
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  );
  const [zoneFilter, setZoneFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<MonitoringStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusRiderId, setFocusRiderId] = useState<string | null>(null);

  const [selectedRiderRoute, setSelectedRiderRoute] = useState<RoutePoint[]>([]);
  const [selectedRiderStats, setSelectedRiderStats] = useState<RouteStats | null>(null);
  const [availableRouteDates, setAvailableRouteDates] = useState<RouteTrailDateOption[]>([]);
  const [selectedRouteDate, setSelectedRouteDate] = useState<string | null>(null);
  const [routeDrawerOpen, setRouteDrawerOpen] = useState(false);
  const [routeLoading, setRouteLoading] = useState(false);
  const [isRouteFullscreen, setIsRouteFullscreen] = useState(false);
  const [flagModalOpen, setFlagModalOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [flagging, setFlagging] = useState(false);

  const { zones: zonesList } = useRiderZone();

  const now = useNow();
  const { filteredEntries, filteredRiders, counts, zoneOptions } = useMemo(
    () =>
      deriveMonitoringState({
        riders,
        zones: zonesList,
        zoneFilter,
        statusFilter,
        searchQuery,
        now,
      }),
    [riders, zonesList, zoneFilter, statusFilter, searchQuery, now],
  );

  const hasActiveFilters = zoneFilter !== 'all' || statusFilter !== 'all' || searchQuery.trim() !== '';
  const focused = riders.find((r) => r.id === focusRiderId);
  const focusedZone = focused ? zonesList.find((z) => z.id === focused.zoneId) : null;

  const resetFilters = () => {
    setZoneFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
  };

  const handleSelectRider = (riderId: string) => {
    if (focusRiderId !== riderId) {
      setRouteDrawerOpen(false);
      setIsRouteFullscreen(false);
      setSelectedRiderRoute([]);
      setSelectedRiderStats(null);
      setAvailableRouteDates([]);
      setSelectedRouteDate(null);
    }
    setFocusRiderId(riderId);
  };

  const handleOpenRouteTrail = async (riderId: string) => {
    setRouteLoading(true);
    try {
      const dates = await getAvailableRouteDatesForRider(riderId, 30);
      if (dates.length === 0) {
        setAvailableRouteDates([]);
        setSelectedRouteDate(null);
        setSelectedRiderRoute([]);
        setSelectedRiderStats(null);
        setRouteDrawerOpen(false);
        pushToast({
          title: 'No route trail',
          description: 'No recorded route trails found for this rider in the last 30 days.',
          tone: 'info',
        });
        return;
      }

      const latestDate = dates[0].date;
      const points = await getRouteForRider(riderId, latestDate);
      if (points.length <= 1) {
        setAvailableRouteDates([]);
        setSelectedRouteDate(null);
        setSelectedRiderRoute([]);
        setSelectedRiderStats(null);
        setRouteDrawerOpen(false);
        pushToast({
          title: 'No route trail',
          description: 'No recorded route trails found for this rider in the last 30 days.',
          tone: 'info',
        });
        return;
      }

      setAvailableRouteDates(dates);
      setSelectedRouteDate(latestDate);
      setSelectedRiderRoute(points);
      setSelectedRiderStats(computeRouteStats(points));
      setRouteDrawerOpen(true);
    } catch (error: unknown) {
      pushToast({
        title: 'Route unavailable',
        description: error instanceof Error ? error.message : 'Could not load route trail.',
        tone: 'error',
      });
    } finally {
      setRouteLoading(false);
    }
  };

  const handleChangeRouteDate = async (nextDate: string) => {
    if (!focused || !nextDate || nextDate === selectedRouteDate) return;
    setRouteLoading(true);
    try {
      const points = await getRouteForRider(focused.id, nextDate);
      if (points.length <= 1) {
        pushToast({
          title: 'No route trail',
          description: `No route points recorded for ${nextDate}.`,
          tone: 'info',
        });
        return;
      }
      setSelectedRouteDate(nextDate);
      setSelectedRiderRoute(points);
      setSelectedRiderStats(computeRouteStats(points));
    } catch (error: unknown) {
      pushToast({
        title: 'Route unavailable',
        description: error instanceof Error ? error.message : 'Could not load route trail for selected date.',
        tone: 'error',
      });
    } finally {
      setRouteLoading(false);
    }
  };

  const handleQuickFlag = async () => {
    if (!focused) return;
    setFlagging(true);
    try {
      await createLiveMonitoringManualFlag({
        riderId: focused.id,
        riderName: focused.name,
        zoneId: focused.zoneId,
        zoneName: focusedZone?.name,
        lat: focused.lat,
        lng: focused.lng,
        reason: flagReason,
      });
      setFlagModalOpen(false);
      setFlagReason('');
      pushToast({ title: 'Rider flagged', description: `${focused.name} was added to the violation feed for follow-up.`, tone: 'success' });
    } catch (error: unknown) {
      pushToast({ title: 'Flag failed', description: error instanceof Error ? error.message : 'Could not flag this rider.', tone: 'error' });
    } finally {
      setFlagging(false);
    }
  };

  const statusChips: { v: MonitoringStatusFilter; l: string; count: number }[] = [
    { v: 'all', l: 'All', count: counts.all },
    { v: 'active', l: 'Live', count: counts.active },
    { v: 'idle', l: 'Idle', count: counts.idle },
    { v: 'violation', l: 'Violation', count: counts.violation },
    { v: 'stale', l: 'Stale', count: counts.stale },
  ];

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[32rem] flex-col">
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left rail */}
        <aside
          className={`${collapsed ? 'relative w-12' : 'absolute inset-y-0 left-0 z-[1150] w-80 max-w-[85vw] shadow-2xl xl:relative xl:z-auto xl:shadow-none'} shrink-0 bg-white border-r border-border transition-all flex flex-col`}
        >
          <div className="flex items-center justify-between p-3 border-b border-border">
            {!collapsed && (
              <div className="flex items-center gap-2 min-w-0">
                <Filter className="w-4 h-4 text-primary shrink-0" />
                <span className="text-sm font-semibold text-foreground">
                  Filters
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="ml-1 text-[11px] font-semibold text-primary hover:text-primary-hover cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="ui-icon-button h-9 w-9 border-0"
              aria-label="Toggle rail"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          </div>

          {!collapsed && (
            <>
              <div className="p-3 space-y-2.5 border-b border-border">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search rider name or code..."
                    aria-label="Search riders"
                    className="w-full h-9 pl-8 pr-8 rounded-md border border-border bg-white text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                  />
                  {searchQuery.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear rider search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="live-monitoring-zone-filter" className="sr-only">
                    Filter by zone
                  </label>
                  <select
                    id="live-monitoring-zone-filter"
                    aria-label="Filter by zone"
                    value={zoneFilter}
                    onChange={(e) => setZoneFilter(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-border bg-white text-xs font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                  >
                    <option value="all">All Zones ({riders.length})</option>
                    {zoneOptions.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} ({z.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by status">
                  {statusChips.map((chip) => {
                    const active = statusFilter === chip.v;
                    return (
                      <button
                        key={chip.v}
                        type="button"
                        onClick={() => setStatusFilter(chip.v)}
                        aria-pressed={active}
                        className={`px-2 py-1 rounded text-[11px] border font-semibold transition cursor-pointer inline-flex items-center gap-1 ${
                          active
                            ? 'bg-accent border-primary/40 text-accent-foreground'
                            : 'bg-white border-border text-muted-foreground hover:text-foreground hover:border-primary/30'
                        }`}
                      >
                        <span>{chip.l}</span>
                        <span className="font-mono text-[10px] opacity-80 tabular-nums">{chip.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="px-3 py-2 flex items-center justify-between border-b border-border/60 text-[10px] uppercase tracking-[0.14em] text-muted-foreground font-mono font-semibold">
                <span>Riders · {filteredEntries.length}</span>
                <span className={counts.live > 0 ? 'text-emerald-600' : ''}>{counts.live} live</span>
              </div>

              <div className="ar-scroll overflow-y-auto flex-1 px-2 py-1.5 space-y-1">
                {filteredEntries.length === 0 ? (
                  <div className="py-8 px-3 text-center space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      {hasActiveFilters ? 'No riders match the current filters.' : 'No riders available.'}
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                ) : (
                  filteredEntries.map((entry) => {
                    const { rider, zoneName, hasCoords, bucket } = entry;
                    const meta = BUCKET_META[bucket];
                    return (
                      <button
                        key={rider.id}
                        type="button"
                        onClick={() => handleSelectRider(rider.id)}
                        className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-panel-bg transition cursor-pointer ${
                          focusRiderId === rider.id ? 'bg-accent' : ''
                        }`}
                      >
                        <img
                          src={rider.avatar}
                          alt=""
                          className={`w-7 h-7 rounded-full bg-white ring-2 shrink-0 ${meta.ring}`}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs text-foreground font-semibold truncate">
                              {rider.name}
                            </span>
                            <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[9px] font-mono font-semibold uppercase ${meta.badge}`}>
                              {meta.label}
                            </span>
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono truncate mt-0.5">
                            {zoneName} · {hasCoords ? relativeTime(rider.lastPing, now) : 'Never'}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </aside>

        {/* Map */}
        <main className="flex-1 flex flex-col relative bg-panel-bg overflow-hidden">
          {/* === Live Map (hidden when route fullscreen) === */}
          <AnimatePresence initial={false}>
            {!isRouteFullscreen && (
              <motion.div
                key="main-map"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.35, ease: [0.4, 0, 0.2, 1] }}
                className="relative p-3 w-full overflow-hidden flex-1 flex flex-col min-h-0"
              >
                <LiveMonitoringMap
                  riders={filteredRiders}
                  zones={zonesList}
                  activeZoneId={zoneFilter}
                  focusRiderId={focusRiderId}
                  onMarkerClick={handleSelectRider}
                  onlineUserIds={onlineUserIds}
                />

                {focused && (
                  <div className="absolute top-3 left-3 right-3 z-[1100] max-h-[calc(100%-1.5rem)] overflow-y-auto bg-white/95 backdrop-blur-md border border-border rounded-xl p-4 shadow-2xl ar-slide-in custom-scrollbar md:top-6 md:left-auto md:right-6 md:w-72 md:max-h-[calc(100%-3rem)]">
                    <div className="flex items-center gap-3 mb-3">
                      <img
                        src={focused.avatar}
                        alt=""
                        className="w-12 h-12 rounded-full bg-panel-bg border border-border ring-2 ring-primary/15"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-foreground truncate">
                          {focused.name}
                        </div>
                        <div className="text-[11px] text-muted-foreground font-mono">
                          {focused.riderCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFocusRiderId(null)}
                        className="text-muted-foreground hover:text-foreground text-xs cursor-pointer"
                        aria-label="Close rider details"
                      >
                        ✕
                      </button>
                    </div>
                    {(() => {
                      const isOnline = Boolean((focused.userId && onlineUserIds.includes(focused.userId)) || onlineUserIds.includes(focused.id));
                      const hasCoords = hasRiderCoords(focused);
                      const isFresh = isRiderFresh(focused, now);
                      const opStatus = focused.operationalStatus || focused.status;
                      const operationalLabel =
                        opStatus === 'active'
                          ? 'In Zone'
                          : opStatus === 'violation'
                          ? 'Violation'
                          : opStatus === 'idle'
                          ? 'Idle'
                          : opStatus;

                      return (
                        <>
                          <div className="space-y-1.5 text-xs">
                            <Row label="Zone" value={focusedZone?.name ?? '—'} />
                            <Row
                              label="Presence"
                              value={
                                <span className={`font-semibold ${isOnline ? 'text-emerald-600' : 'text-slate-500'}`}>
                                  {isOnline ? 'Online' : 'Offline'}
                                </span>
                              }
                            />
                            <Row
                              label="Tracking"
                              value={
                                <span className={`font-semibold ${isFresh ? 'text-emerald-600' : hasCoords ? 'text-amber-600' : 'text-slate-500'}`}>
                                  {isFresh ? 'Live' : hasCoords ? 'Stale' : 'Not Tracking'}
                                </span>
                              }
                            />
                            <Row
                              label="Geofence"
                              value={
                                <span className={`capitalize font-semibold ${opStatus === 'active' ? 'text-emerald-600' : opStatus === 'idle' ? 'text-amber-600' : opStatus === 'violation' ? 'text-red-600' : 'text-muted-foreground'}`}>
                                  {operationalLabel}
                                </span>
                              }
                            />
                            <Row
                              label={isFresh ? 'Coords' : 'Last Coords'}
                              mono
                              value={
                                hasCoords
                                  ? `${focused.lat.toFixed(5)}, ${focused.lng.toFixed(5)}`
                                  : 'No location history'
                              }
                            />
                            <Row label="Speed" mono value={isFresh ? `${Math.round(focused.speed)} km/h` : '—'} />
                            <Row label="Last ping" mono value={focused.lastPing ? relativeTime(focused.lastPing, now) : 'Never'} />
                          </div>
                          {!hasCoords && (
                            <div className="mt-2.5 p-2 bg-amber-50 border border-amber-200/60 rounded-lg text-[11px] text-amber-800 font-medium text-center">
                              No location history available.
                            </div>
                          )}
                        </>
                      );
                    })()}
                    <button
                      type="button"
                      disabled={routeLoading}
                      onClick={() => void handleOpenRouteTrail(focused.id)}
                      className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-panel-bg px-3 py-2 text-xs font-semibold text-foreground hover:border-primary/40 hover:text-primary transition disabled:opacity-60 cursor-pointer"
                    >
                      <Route className="w-3.5 h-3.5" />
                      {routeLoading ? 'Loading route trail…' : 'View Route Trail'}
                    </button>
                    <div className="mt-2.5 pt-2.5 border-t border-border grid grid-cols-3 gap-1.5">
                      <ActionBtn icon={MessageSquare} label="Message" disabled unavailable />
                      <ActionBtn icon={Phone} label="Call" href={phoneHref(focused.phone) ?? undefined} disabled={!phoneHref(focused.phone)} title={!focused.phone ? 'No phone number is stored for this rider' : 'Open this device’s phone dialer'} />
                      <ActionBtn icon={Flag} label="Flag" tone="red" onClick={() => setFlagModalOpen(true)} />
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* === Route Trail Drawer === */}
          <AnimatePresence>
            {routeDrawerOpen && selectedRiderRoute.length > 1 && (
              <motion.div
                key="route-drawer"
                initial={{ opacity: 0, y: 40 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 40 }}
                transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
                className={`border-t border-border p-4 bg-white flex flex-col overflow-hidden z-[500] min-h-0 transition-[flex] duration-300 ease-in-out ${
                  isRouteFullscreen ? 'flex-1' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-sm font-semibold text-foreground">
                      Rider Route Trail
                    </h3>
                    {availableRouteDates.length > 0 && (
                      <select
                        aria-label="Select route trail date"
                        value={selectedRouteDate ?? availableRouteDates[0].date}
                        disabled={routeLoading}
                        onChange={(event) => void handleChangeRouteDate(event.target.value)}
                        className="h-7 rounded-md border border-border bg-panel-bg px-2 font-mono text-xs font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:opacity-60 cursor-pointer"
                      >
                        {availableRouteDates.map((option) => (
                          <option key={option.date} value={option.date}>
                            {formatRouteDateOption(option, formatManilaDateKey(new Date(now)))}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setIsRouteFullscreen(!isRouteFullscreen)}
                      className="text-[10px] uppercase font-bold tracking-wider px-2 py-1 bg-accent text-accent-foreground rounded hover:bg-primary/10 transition-colors cursor-pointer"
                    >
                      {isRouteFullscreen ? 'Minimize' : 'Fullscreen'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRouteDrawerOpen(false);
                        setIsRouteFullscreen(false);
                      }}
                      className="text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
                <div className="flex-1 min-h-0 relative flex flex-col">
                  <RouteTrailMap
                    key={selectedRouteDate ?? 'route'}
                    points={selectedRiderRoute}
                    stats={selectedRiderStats}
                    riderName={focused?.name ?? ''}
                    zoneName={focusedZone?.name ?? ''}
                    mapHeight={isRouteFullscreen ? '100%' : '220px'}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      <EventTicker violations={violations} />
      <Modal open={flagModalOpen} onClose={() => !flagging && setFlagModalOpen(false)} dismissible={!flagging} title="Flag rider for follow-up?" subtitle={focused?.name}>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">This creates a persisted <strong className="text-foreground">manual flag</strong> incident using the existing violations workflow. It does not change attendance or payroll records.</p>
          <div><label htmlFor="quick-flag-reason" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Reason (optional)</label><textarea id="quick-flag-reason" value={flagReason} onChange={(event) => setFlagReason(event.target.value)} maxLength={500} rows={3} className="w-full resize-none rounded-lg border border-border p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" placeholder="Add context for Admin/HR follow-up" /></div>
          <div className="flex justify-end gap-2"><button type="button" disabled={flagging} onClick={() => setFlagModalOpen(false)} className="rounded-lg border border-border px-4 py-2 text-xs font-semibold disabled:opacity-60">Cancel</button><button type="button" disabled={flagging || !focused} onClick={() => void handleQuickFlag()} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60">{flagging ? 'Saving flag…' : 'Create manual flag'}</button></div>
        </div>
      </Modal>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 border-b border-border/70 last:border-0">
      <span className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground font-semibold">
        {label}
      </span>
      <span
        className={`text-foreground ${mono ? 'font-mono text-[11px] tabular-nums' : 'font-semibold'}`}
      >
        {value}
      </span>
    </div>
  );
}

function ActionBtn({
  icon: Icon,
  label,
  tone,
  href,
  onClick,
  disabled = false,
  unavailable = false,
  title,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  tone?: 'red';
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  unavailable?: boolean;
  title?: string;
}) {
  const className = `flex flex-col items-center gap-1 py-2 rounded-md border text-[10px] font-semibold transition ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:shadow-sm'} ${tone === 'red' ? 'bg-red-50 border-red-500/30 text-red-700' : 'bg-white border-border text-muted-foreground hover:text-primary'}`;
  const content = (
    <>
      <Icon className="w-3.5 h-3.5" />
      {label}
      {unavailable ? ' · Soon' : ''}
    </>
  );
  if (href && !disabled) return <a href={href} title={title} className={className}>{content}</a>;
  return <button type="button" disabled={disabled} onClick={onClick} title={title ?? (unavailable ? `${label} is not yet available` : label)} className={className}>{content}</button>;
}
