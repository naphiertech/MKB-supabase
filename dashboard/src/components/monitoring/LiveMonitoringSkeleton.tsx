export function LiveMonitoringSkeleton() {
  const rowWidths = ['w-28', 'w-24', 'w-32', 'w-28', 'w-20', 'w-28'];
  const subWidths = ['w-36', 'w-32', 'w-40', 'w-28', 'w-36', 'w-32'];
  const chipWidths = ['w-12', 'w-14', 'w-12', 'w-20', 'w-14'];

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Live Monitoring"
      data-skeleton-page
      className="flex h-[calc(100dvh-4rem)] min-h-[32rem] w-full min-w-0 max-w-none flex-col overflow-hidden"
    >
      <span className="sr-only">Loading Live Monitoring</span>
      <div aria-hidden="true" className="flex flex-1 flex-col min-h-0">
        <div className="flex-1 flex overflow-hidden relative">
          {/* Collapsed rail (<xl) */}
          <div className="flex xl:hidden w-12 shrink-0 flex-col items-center border-r border-border bg-white p-3">
            <div className="h-9 w-9 rounded-md ar-shimmer" />
          </div>

          {/* Expanded rail (xl+) */}
          <aside
            data-testid="live-monitoring-skeleton-rail"
            className="hidden xl:flex w-80 shrink-0 bg-white border-r border-border flex-col"
          >
            <div className="flex items-center justify-between p-3 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded ar-shimmer" />
                <div className="w-16 h-4 rounded ar-shimmer" />
              </div>
              <div className="w-9 h-9 rounded-md ar-shimmer" />
            </div>

            <div className="p-3 space-y-2.5 border-b border-border">
              <div className="w-full h-9 rounded-md bg-panel-bg border border-border ar-shimmer opacity-60" />
              <div className="w-full h-9 rounded-md bg-panel-bg border border-border ar-shimmer opacity-60" />
              <div className="flex flex-wrap gap-1">
                {chipWidths.map((widthClass, idx) => (
                  <div
                    key={idx}
                    className={`${widthClass} h-6 rounded border border-border bg-panel-bg ar-shimmer opacity-60`}
                  />
                ))}
              </div>
            </div>

            <div className="px-3 py-2 flex items-center justify-between border-b border-border/60">
              <div className="w-20 h-3 rounded ar-shimmer" />
              <div className="w-10 h-3 rounded ar-shimmer" />
            </div>

            <div className="flex-1 overflow-hidden px-2 py-1.5 space-y-1">
              {rowWidths.map((widthClass, idx) => (
                <div key={idx} className="flex items-center gap-2.5 px-2.5 py-2 rounded-md">
                  <div className="w-7 h-7 rounded-full ar-shimmer shrink-0" />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className={`${widthClass} h-3 rounded ar-shimmer`} />
                      <div className="w-11 h-3.5 rounded ar-shimmer shrink-0" />
                    </div>
                    <div className={`${subWidths[idx]} max-w-full h-2.5 rounded ar-shimmer`} />
                  </div>
                </div>
              ))}
            </div>
          </aside>

          {/* Framed map area */}
          <div
            data-testid="live-monitoring-skeleton-map"
            className="flex-1 flex flex-col relative bg-panel-bg p-3 min-h-0"
          >
            <div className="relative flex-1 rounded-xl border border-border overflow-hidden bg-white shadow-sm min-h-[24rem]">
              <div className="absolute inset-0 ar-shimmer opacity-35" />

              {/* Mobile status overlay */}
              <div className="sm:hidden absolute left-3 top-3 rounded-xl border border-border bg-white/95 p-2 shadow-md w-36 space-y-1.5">
                <div className="flex items-center justify-between pb-1 border-b border-border/60">
                  <div className="w-12 h-2.5 rounded ar-shimmer" />
                  <div className="w-9 h-2.5 rounded ar-shimmer" />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="h-3 rounded ar-shimmer" />
                  <div className="h-3 rounded ar-shimmer" />
                  <div className="h-3 rounded ar-shimmer" />
                  <div className="h-3 rounded ar-shimmer" />
                </div>
              </div>

              {/* Desktop status overlay */}
              <div className="hidden sm:block absolute left-3 top-3 rounded-xl border border-border bg-white/95 p-3 shadow-md min-w-[164px]">
                <div className="flex items-center justify-between gap-3 pb-1.5 mb-2 border-b border-border/50">
                  <div className="w-20 h-2.5 rounded ar-shimmer" />
                  <div className="w-10 h-2.5 rounded ar-shimmer" />
                </div>
                <div className="space-y-2">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3">
                      <div className="w-20 h-3 rounded ar-shimmer" />
                      <div className="w-4 h-3 rounded ar-shimmer" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Top-right map control stack */}
              <div className="absolute top-3 right-3 flex flex-col gap-1.5 items-end">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="map-control-button rounded-md bg-white/95 border border-border shadow-md ar-shimmer opacity-80"
                  />
                ))}
                <div className="h-11 w-24 rounded-md bg-white/95 border border-border shadow-md ar-shimmer opacity-80" />
              </div>

              {/* Bottom-left tracking pill */}
              <div className="absolute bottom-3 left-3 rounded-lg border border-border bg-white/95 px-3 py-2 shadow-lg flex items-center gap-2">
                <div className="w-2 h-2 rounded-full ar-shimmer shrink-0" />
                <div className="w-44 h-3 rounded ar-shimmer" />
              </div>
            </div>
          </div>
        </div>

        {/* Bottom EventTicker bar */}
        <div
          data-testid="live-monitoring-skeleton-ticker"
          className="border-t border-border bg-panel-bg py-2.5 px-3 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="h-5 w-20 rounded bg-accent/60 border border-primary/20 shrink-0" />
            <div className="h-3.5 w-64 max-w-full rounded ar-shimmer" />
          </div>
          <div className="h-8 w-8 rounded-md border border-border bg-white shrink-0 ar-shimmer" />
        </div>
      </div>
    </div>
  );
}
