import { SkeletonBlock, SkeletonPage, SkeletonTable } from '../common/SkeletonPrimitives';

export function PayrollAdjustmentsSkeleton() {
  return (
    <SkeletonPage className="space-y-5" label="Loading Rider Payroll Adjustments">
      {/* Top Actions & Toolbar */}
      <section className="ui-toolbar flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between md:p-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-4 w-4 rounded" />
            <SkeletonBlock className="h-5 w-56 rounded" />
          </div>
          <SkeletonBlock className="h-3 w-80 max-w-full rounded" />
        </div>
        <SkeletonBlock className="h-11 w-full sm:w-44 rounded-lg shrink-0" />
      </section>

      {/* Tabbed Card Workspace */}
      <section className="ui-card overflow-hidden">
        {/* Tab Headers */}
        <div className="flex overflow-x-auto border-b border-border px-4 pt-3 gap-6">
          <SkeletonBlock className="h-6 w-28 rounded-t" />
          <SkeletonBlock className="h-6 w-16 rounded-t" />
          <SkeletonBlock className="h-6 w-16 rounded-t" />
          <SkeletonBlock className="h-6 w-28 rounded-t" />
        </div>

        <div className="min-w-0 space-y-4 p-4 sm:p-5">
          {/* Workspace Header */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <SkeletonBlock className="h-4 w-36 rounded" />
              <SkeletonBlock className="h-3 w-72 max-w-full rounded" />
            </div>
            <SkeletonBlock className="h-9 w-24 rounded-lg" />
          </div>

          {/* Framed Filter Panel */}
          <div className="rounded-xl border border-border bg-panel-bg/60 p-3.5 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="space-y-1">
                  <SkeletonBlock className="h-3 w-20" />
                  <SkeletonBlock className="h-9 w-full rounded-lg" />
                </div>
              ))}
            </div>
            <div className="pt-1 border-t border-border/70">
              <SkeletonBlock className="h-3 w-16" />
            </div>
          </div>

          {/* Rider Summary Table (6 columns matching Open Obligations) */}
          <SkeletonTable
            rows={4}
            columns={6}
            columnWeights={[2, 1.2, 1.2, 1.2, 1.2, 0.8]}
            minWidthClassName=""
            showToolbar={false}
            showFooter={false}
            mobileCards={false}
          />
        </div>
      </section>
    </SkeletonPage>
  );
}
