import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  FileText,
  Loader2,
  Printer,
  Search,
  Users,
  X,
} from 'lucide-react';
import { appToast } from '../../hooks/useToast';
import { buildDtrDocumentData } from '../../lib/exports/employeeDocument';
import {
  downloadBulkDtrPackage,
  type BulkDtrFormat,
  type BulkDtrProgress,
} from '../../lib/exports/bulkDtrExport';
import {
  listAttendanceContext,
  type AttendanceContextLog,
} from '../../services/attendance/attendanceContextService';

export interface BulkDtrRiderOption {
  id: string;
  name: string;
  mkb_id?: string | null;
  zoneName?: string | null;
}

interface BulkDtrExportModalProps {
  open: boolean;
  onClose: () => void;
  riders: BulkDtrRiderOption[];
  selectedHubId: string | null;
  defaultMonth: string;
}

function getMonthBounds(month: string): {
  monthStart: string;
  monthEnd: string;
  monthName: string;
  year: number;
} | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;

  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(daysInMonth).padStart(2, '0')}`;
  const monthName = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'long',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));

  return { monthStart, monthEnd, monthName, year };
}

export function BulkDtrExportModal({
  open,
  onClose,
  riders,
  selectedHubId,
  defaultMonth,
}: BulkDtrExportModalProps) {
  const [month, setMonth] = useState(defaultMonth);
  const [format, setFormat] = useState<BulkDtrFormat>('merged-pdf');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<BulkDtrProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setMonth(defaultMonth);
    setSearchQuery('');
    setSelectedIds(new Set(riders.map((rider) => rider.id)));
    setProgress(null);
    setErrorMessage(null);
  }, [defaultMonth, open, riders]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isExporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExporting, onClose, open]);

  const filteredRiders = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return riders;
    return riders.filter((rider) => {
      const nameMatch = rider.name.toLowerCase().includes(query);
      const idMatch = (rider.mkb_id ?? '').toLowerCase().includes(query);
      const zoneMatch = (rider.zoneName ?? '').toLowerCase().includes(query);
      return nameMatch || idMatch || zoneMatch;
    });
  }, [riders, searchQuery]);

  const visibleSelectedCount = useMemo(
    () => filteredRiders.reduce((count, rider) => count + (selectedIds.has(rider.id) ? 1 : 0), 0),
    [filteredRiders, selectedIds],
  );
  const allVisibleSelected =
    filteredRiders.length > 0 && visibleSelectedCount === filteredRiders.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < filteredRiders.length;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  if (!open) return null;

  const selectedCount = selectedIds.size;
  const parsedMonth = getMonthBounds(month);

  const toggleRider = (riderId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(riderId)) next.delete(riderId);
      else next.add(riderId);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const rider of filteredRiders) {
          next.delete(rider.id);
        }
      } else {
        for (const rider of filteredRiders) {
          next.add(rider.id);
        }
      }
      return next;
    });
  };

  const handleClose = () => {
    if (isExporting) return;
    onClose();
  };

  const handleExport = async () => {
    if (!parsedMonth) {
      setErrorMessage('Select a valid month period.');
      return;
    }
    const targetRiders = riders.filter((rider) => selectedIds.has(rider.id));
    if (targetRiders.length === 0) {
      setErrorMessage('Select at least one rider to generate DTRs.');
      return;
    }

    setErrorMessage(null);
    setIsExporting(true);
    setProgress({
      current: 0,
      total: targetRiders.length,
      message: `Loading attendance records for ${parsedMonth.monthName} ${parsedMonth.year}…`,
    });

    try {
      const contextLogs = await listAttendanceContext({
        fromDate: parsedMonth.monthStart,
        toDate: parsedMonth.monthEnd,
        hubId: selectedHubId,
        riderId: targetRiders.length === 1 ? targetRiders[0].id : undefined,
      });

      const logsByRider = new Map<string, AttendanceContextLog[]>();
      for (const log of contextLogs) {
        const list = logsByRider.get(log.riderId);
        if (list) list.push(log);
        else logsByRider.set(log.riderId, [log]);
      }

      const calendarDate = new Date(`${parsedMonth.monthStart}T00:00:00.000Z`);
      const documents = targetRiders.map((rider) =>
        buildDtrDocumentData({
          riderName: rider.name,
          riderRole: 'RIDER',
          zoneName: rider.zoneName || 'Zamboanga City',
          calendarDate,
          logs: logsByRider.get(rider.id) ?? [],
        }),
      );

      const result = await downloadBulkDtrPackage(documents, {
        format,
        monthLabel: `${parsedMonth.monthName}_${parsedMonth.year}`,
        onProgress: setProgress,
      });

      if (result.failures.length > 0) {
        appToast.warning(
          `Exported ${result.generatedCount} DTR${result.generatedCount === 1 ? '' : 's'} with ${result.failures.length} skipped.`,
        );
      } else {
        appToast.success(
          result.generatedCount === 1
            ? `Downloaded DTR for ${targetRiders[0].name}.`
            : `Exported ${result.generatedCount} rider DTRs (${result.format === 'zip' ? 'ZIP archive' : 'merged PDF'}).`,
        );
      }
      onClose();
    } catch (error) {
      console.error('Failed to export DTR package:', error);
      const message = error instanceof Error ? error.message : 'Unable to generate DTR export.';
      setErrorMessage(message);
      appToast.error(message);
    } finally {
      setIsExporting(false);
    }
  };

  const progressPercent =
    progress && progress.total > 0
      ? Math.min(100, Math.max(8, Math.round((progress.current / progress.total) * 100)))
      : 15;

  const formatSuffix =
    selectedCount <= 1 ? 'PDF' : format === 'merged-pdf' ? 'Merged PDF' : 'ZIP';

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/60 p-2 backdrop-blur-[2px] sm:p-4"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-dtr-modal-title"
        aria-describedby="bulk-dtr-modal-desc"
        onClick={(event) => event.stopPropagation()}
        className="viewport-dialog relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200 sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h3 id="bulk-dtr-modal-title" className="text-base font-bold text-foreground">
              Generate Daily Time Record (DTR)
            </h3>
            <p id="bulk-dtr-modal-desc" className="mt-0.5 text-xs text-muted-foreground">
              Export official dual-copy A4 DTR forms for one rider or your entire fleet in one go.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isExporting}
            aria-label="Close DTR export modal"
            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-panel-bg hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          {/* Month & Output Format */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="bulk-dtr-month"
                className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
              >
                Month Period
              </label>
              <input
                id="bulk-dtr-month"
                type="month"
                value={month}
                disabled={isExporting}
                onChange={(event) => setMonth(event.target.value)}
                className="att-input w-full disabled:opacity-60"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Batch Output Format
              </span>
              <div role="radiogroup" aria-label="DTR export format" className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  role="radio"
                  aria-checked={format === 'merged-pdf'}
                  disabled={isExporting}
                  onClick={() => setFormat('merged-pdf')}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition ${
                    format === 'merged-pdf'
                      ? 'border-primary bg-accent/60 text-foreground shadow-2xs'
                      : 'border-border bg-panel-bg text-muted-foreground hover:border-primary/40 hover:text-foreground'
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  <FileText
                    className={`h-4 w-4 shrink-0 ${
                      format === 'merged-pdf' ? 'text-primary' : 'text-muted-foreground'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold leading-tight">Merged PDF</div>
                    <div className="truncate text-[10px] text-muted-foreground">1 printable file</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={format === 'zip'}
                  disabled={isExporting}
                  onClick={() => setFormat('zip')}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition ${
                    format === 'zip'
                      ? 'border-primary bg-accent/60 text-foreground shadow-2xs'
                      : 'border-border bg-panel-bg text-muted-foreground hover:border-primary/40 hover:text-foreground'
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  <Archive
                    className={`h-4 w-4 shrink-0 ${
                      format === 'zip' ? 'text-primary' : 'text-muted-foreground'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold leading-tight">ZIP Archive</div>
                    <div className="truncate text-[10px] text-muted-foreground">PDF per rider</div>
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* Rider Selection Checklist */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-3.5 w-3.5 text-primary" />
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Select Riders
                </span>
              </div>
              <span className="rounded-full border border-border bg-panel-bg px-2.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                {selectedCount} of {riders.length} selected
              </span>
            </div>

            {/* Search + Select All bar */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  disabled={isExporting}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Filter by rider name, MKB ID, or zone..."
                  aria-label="Filter riders for DTR export"
                  className="att-input w-full"
                  style={{ paddingLeft: '30px' }}
                />
              </div>

              <label className="inline-flex cursor-pointer select-none items-center gap-2 rounded-lg border border-border bg-panel-bg px-3 py-1.5 text-xs font-semibold text-foreground transition hover:border-primary/40">
                <input
                  ref={selectAllCheckboxRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  disabled={isExporting || filteredRiders.length === 0}
                  onChange={toggleAllVisible}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <span>{allVisibleSelected ? 'Deselect all' : 'Select all'}</span>
              </label>
            </div>

            {/* Checklist Items */}
            <div className="max-h-60 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-white">
              {riders.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                  No riders available in this hub scope.
                </div>
              ) : filteredRiders.length === 0 ? (
                <div className="space-y-2 px-4 py-8 text-center text-xs text-muted-foreground">
                  <p>No riders match &ldquo;{searchQuery.trim()}&rdquo;.</p>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="font-semibold text-primary hover:underline"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                filteredRiders.map((rider) => {
                  const checked = selectedIds.has(rider.id);
                  return (
                    <label
                      key={rider.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition ${
                        checked ? 'bg-primary/[0.04]' : 'hover:bg-panel-bg/80'
                      } ${isExporting ? 'pointer-events-none opacity-65' : ''}`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isExporting}
                          onChange={() => toggleRider(rider.id)}
                          className="h-4 w-4 shrink-0 rounded border-border accent-primary"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-foreground">{rider.name}</div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {rider.zoneName || 'Zamboanga City'}
                          </div>
                        </div>
                      </div>
                      {rider.mkb_id && (
                        <span className="shrink-0 rounded border border-border bg-panel-bg px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                          {rider.mkb_id}
                        </span>
                      )}
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Loading Progress Container */}
          {isExporting && progress && (
            <div
              role="status"
              aria-live="polite"
              className="space-y-2 rounded-xl border border-primary/25 bg-accent/50 p-3.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>{progress.message}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/80">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {errorMessage}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-panel-bg/60 px-4 py-3 sm:px-6">
          <div className="text-[11px] text-muted-foreground">
            {parsedMonth
              ? `${parsedMonth.monthName} ${parsedMonth.year} · Dual-copy A4`
              : 'Select a month period'}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              disabled={isExporting}
              className="rounded-lg px-4 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-panel-bg hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isExporting || selectedCount === 0 || !parsedMonth}
              onClick={handleExport}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Printer className="h-4 w-4" />
              )}
              <span>
                {isExporting
                  ? 'Generating…'
                  : `Export ${selectedCount} DTR${selectedCount === 1 ? '' : 's'} (${formatSuffix})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
