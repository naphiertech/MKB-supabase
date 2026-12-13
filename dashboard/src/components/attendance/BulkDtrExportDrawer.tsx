import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { RightDrawer } from '../common/RightDrawer';
import { appToast } from '../../hooks/useToast';
import {
  buildDtrDocumentData,
  type DtrDocumentData,
} from '../../lib/exports/employeeDocument';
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

interface BulkDtrExportDrawerProps {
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

function groupLogsByRider(logs: AttendanceContextLog[]): Map<string, AttendanceContextLog[]> {
  const grouped = new Map<string, AttendanceContextLog[]>();
  for (const log of logs) {
    const existing = grouped.get(log.riderId);
    if (existing) existing.push(log);
    else grouped.set(log.riderId, [log]);
  }
  return grouped;
}

function DtrPaperPreview({ documentData }: { documentData: DtrDocumentData }) {
  const { employee, month, rows, contextNotes } = documentData;
  return (
    <div className="mx-auto w-full max-w-[540px] rounded-md border border-border bg-white p-4 text-foreground shadow-sm sm:p-5">
      <div className="text-center">
        <div className="text-xs font-bold tracking-wide">DAILY TIME RECORD</div>
        <div className="mt-2 border-b border-foreground pb-0.5 text-[11px] font-bold uppercase">
          {employee.name}
        </div>
        <div className="text-[9px] italic text-muted-foreground">(NAME)</div>
      </div>

      <div className="mt-2.5 space-y-1 text-[10px]">
        <div className="flex items-baseline gap-2">
          <span className="shrink-0 text-muted-foreground">Position:</span>
          <span className="flex-1 border-b border-border/80 font-bold uppercase">
            {employee.role}
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="shrink-0 text-muted-foreground">Area of Assignment:</span>
          <span className="flex-1 border-b border-border/80 font-bold">
            {employee.zoneName}
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="shrink-0 text-muted-foreground">For the month of:</span>
          <span className="flex-1 border-b border-border/80 font-bold">
            {month.monthName} {month.year}
          </span>
        </div>
        <div className="pt-0.5 text-[9px] text-muted-foreground">
          Official hrs. for arrival (Reg.Days) and Departure (Saturdays)
        </div>
      </div>

      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-center font-mono text-[9.5px] leading-tight">
          <thead>
            <tr className="bg-panel-bg/60 font-sans text-[8.5px] font-bold">
              <th rowSpan={2} className="border border-foreground/40 px-1 py-1 align-middle">
                DAY
              </th>
              <th colSpan={2} className="border border-foreground/40 px-1 py-0.5">
                A.M.
              </th>
              <th colSpan={2} className="border border-foreground/40 px-1 py-0.5">
                P.M.
              </th>
              <th colSpan={2} className="border border-foreground/40 px-1 py-0.5">
                overtime
              </th>
              <th colSpan={2} className="border border-foreground/40 px-1 py-0.5">
                undertime
              </th>
            </tr>
            <tr className="bg-panel-bg/60 font-sans text-[8px] font-semibold">
              <th className="border border-foreground/40 px-1 py-0.5">in</th>
              <th className="border border-foreground/40 px-1 py-0.5">out</th>
              <th className="border border-foreground/40 px-1 py-0.5">in</th>
              <th className="border border-foreground/40 px-1 py-0.5">out</th>
              <th className="border border-foreground/40 px-1 py-0.5">in</th>
              <th className="border border-foreground/40 px-1 py-0.5">out</th>
              <th className="border border-foreground/40 px-1 py-0.5">HRS.</th>
              <th className="border border-foreground/40 px-1 py-0.5">MIN.</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isTotal = row.day === 'TOTAL';
              return (
                <tr
                  key={String(row.day)}
                  className={isTotal ? 'bg-panel-bg/80 font-bold' : 'hover:bg-panel-bg/40'}
                >
                  <td
                    className={`border border-foreground/30 px-1 py-[3px] ${
                      isTotal ? 'text-left' : 'text-center'
                    }`}
                  >
                    {row.day}
                  </td>
                  <td className="border border-foreground/30 px-1 py-[3px]">{row.amIn}</td>
                  <td className="border border-foreground/30 px-1 py-[3px]">{row.amOut}</td>
                  <td className="border border-foreground/30 px-1 py-[3px]">{row.pmIn}</td>
                  <td className="border border-foreground/30 px-1 py-[3px]">{row.pmOut}</td>
                  <td className="border border-foreground/30 px-1 py-[3px]">{row.overtimeIn}</td>
                  <td className="border border-foreground/30 px-1 py-[3px]">{row.overtimeOut}</td>
                  <td className="border border-foreground/30 px-1 py-[3px]">{row.undertimeHours}</td>
                  <td className="border border-foreground/30 px-1 py-[3px]">
                    {row.undertimeMinutes}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {contextNotes.length > 0 && (
        <div className="mt-2.5 rounded border border-border bg-panel-bg/60 p-2 text-[9.5px]">
          <div className="font-bold uppercase tracking-wide text-foreground">Attendance Context</div>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            {contextNotes.slice(0, 4).map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          {contextNotes.length > 4 && (
            <div className="mt-1 text-[9px] italic text-muted-foreground">
              +{contextNotes.length - 4} more entries (included on supplemental sheet).
            </div>
          )}
        </div>
      )}

      <div className="mt-3 text-center text-[9.5px]">
        <p className="text-muted-foreground">
          I hereby certify that the above records are true and correct.
        </p>
        <div className="mx-auto mt-3.5 max-w-[220px] border-b border-foreground pb-0.5 text-[10px] font-bold uppercase">
          {employee.name}
        </div>
        <p className="mt-2.5 italic text-muted-foreground">
          Verified as to the prescribed office hours.
        </p>
        <div className="mx-auto mt-4 max-w-[220px] border-b border-foreground" />
      </div>
    </div>
  );
}

export function BulkDtrExportDrawer({
  open,
  onClose,
  riders,
  selectedHubId,
  defaultMonth,
}: BulkDtrExportDrawerProps) {
  const [month, setMonth] = useState(defaultMonth);
  const [format, setFormat] = useState<BulkDtrFormat>('merged-pdf');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [previewRiderId, setPreviewRiderId] = useState<string | null>(null);
  const [logsByRider, setLogsByRider] = useState<Map<string, AttendanceContextLog[]>>(
    () => new Map(),
  );
  const [loadedScopeKey, setLoadedScopeKey] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<BulkDtrProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setMonth(defaultMonth);
    setSearchQuery('');
    setSelectedIds(new Set(riders.map((rider) => rider.id)));
    setPreviewRiderId(riders[0]?.id ?? null);
    setProgress(null);
    setErrorMessage(null);
  }, [defaultMonth, open, riders]);

  const parsedMonth = useMemo(() => getMonthBounds(month), [month]);
  const currentScopeKey = parsedMonth ? `${month}|${selectedHubId ?? 'all'}` : null;

  useEffect(() => {
    if (!open || !parsedMonth || !currentScopeKey) return;
    let active = true;
    setIsLoadingPreview(true);
    setPreviewError(null);

    void listAttendanceContext({
      fromDate: parsedMonth.monthStart,
      toDate: parsedMonth.monthEnd,
      hubId: selectedHubId,
    })
      .then((logs) => {
        if (!active) return;
        setLogsByRider(groupLogsByRider(logs));
        setLoadedScopeKey(currentScopeKey);
      })
      .catch((error) => {
        if (!active) return;
        const message =
          error instanceof Error ? error.message : 'Unable to load DTR preview records.';
        setPreviewError(message);
        setLoadedScopeKey(null);
      })
      .finally(() => {
        if (active) setIsLoadingPreview(false);
      });

    return () => {
      active = false;
    };
  }, [open, parsedMonth, currentScopeKey, selectedHubId, reloadNonce]);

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

  const previewPool = useMemo(() => {
    const selected = riders.filter((rider) => selectedIds.has(rider.id));
    return selected.length > 0 ? selected : riders;
  }, [riders, selectedIds]);

  const activePreviewRider = useMemo(() => {
    if (previewRiderId) {
      const explicit = riders.find((rider) => rider.id === previewRiderId);
      if (explicit) return explicit;
    }
    return previewPool[0] ?? riders[0] ?? null;
  }, [previewPool, previewRiderId, riders]);

  const previewPosition = activePreviewRider
    ? previewPool.findIndex((rider) => rider.id === activePreviewRider.id)
    : -1;

  const previewDocument = useMemo(() => {
    if (!activePreviewRider || !parsedMonth) return null;
    const calendarDate = new Date(`${parsedMonth.monthStart}T00:00:00.000Z`);
    return buildDtrDocumentData({
      riderName: activePreviewRider.name,
      riderRole: 'RIDER',
      zoneName: activePreviewRider.zoneName || 'Zamboanga City',
      calendarDate,
      logs: logsByRider.get(activePreviewRider.id) ?? [],
    });
  }, [activePreviewRider, logsByRider, parsedMonth]);

  const selectedCount = selectedIds.size;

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

  const stepPreview = (delta: -1 | 1) => {
    if (previewPool.length === 0) return;
    const currentIdx = previewPosition >= 0 ? previewPosition : 0;
    const nextIdx = (currentIdx + delta + previewPool.length) % previewPool.length;
    setPreviewRiderId(previewPool[nextIdx].id);
  };

  const handleClose = () => {
    if (isExporting) return;
    onClose();
  };

  const handleExport = async () => {
    if (!parsedMonth || !currentScopeKey) {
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
      message: `Preparing DTRs for ${parsedMonth.monthName} ${parsedMonth.year}…`,
    });

    try {
      let groupedLogs = logsByRider;
      if (loadedScopeKey !== currentScopeKey || previewError) {
        const fetchedLogs = await listAttendanceContext({
          fromDate: parsedMonth.monthStart,
          toDate: parsedMonth.monthEnd,
          hubId: selectedHubId,
        });
        groupedLogs = groupLogsByRider(fetchedLogs);
        setLogsByRider(groupedLogs);
        setLoadedScopeKey(currentScopeKey);
        setPreviewError(null);
      }

      const calendarDate = new Date(`${parsedMonth.monthStart}T00:00:00.000Z`);
      const documents = targetRiders.map((rider) =>
        buildDtrDocumentData({
          riderName: rider.name,
          riderRole: 'RIDER',
          zoneName: rider.zoneName || 'Zamboanga City',
          calendarDate,
          logs: groupedLogs.get(rider.id) ?? [],
        }),
      );

      const result = await downloadBulkDtrPackage(documents, {
        format,
        monthLabel: `${parsedMonth.monthName}_${parsedMonth.year}`,
        onProgress: setProgress,
      });

      if (result.failures.length > 0) {
        appToast.warning(
          `Opened ${result.generatedCount} DTR${result.generatedCount === 1 ? '' : 's'} with ${result.failures.length} skipped.`,
        );
      } else {
        appToast.success(
          result.generatedCount === 1
            ? `Opened DTR preview for ${targetRiders[0].name}.`
            : `Opened ${result.generatedCount} rider DTRs (${result.format === 'zip' ? 'ZIP archive' : 'merged PDF'}).`,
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
    <RightDrawer
      open={open}
      onClose={handleClose}
      dismissible={!isExporting}
      widthClassName="max-w-5xl"
      ariaLabelledBy="bulk-dtr-drawer-title"
      ariaDescribedBy="bulk-dtr-drawer-desc"
      closeLabel="Close DTR drawer"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
        <div>
          <h3 id="bulk-dtr-drawer-title" className="text-base font-bold text-foreground">
            Generate Daily Time Record (DTR)
          </h3>
          <p id="bulk-dtr-drawer-desc" className="mt-0.5 text-xs text-muted-foreground">
            Preview official A4 DTR sheets and open one or multiple rider records in a new tab.
          </p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={isExporting}
          aria-label="Close DTR export drawer"
          className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-panel-bg hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* Left Controls & Rider Checklist */}
        <div className="flex flex-col gap-4">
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

          {/* Rider Selection Checklist */}
          <div className="flex min-h-0 flex-1 flex-col space-y-2.5">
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

            <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-white lg:max-h-[380px]">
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
                  const isPreviewing = activePreviewRider?.id === rider.id;
                  return (
                    <div
                      key={rider.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 text-xs transition ${
                        isPreviewing
                          ? 'bg-accent/60'
                          : checked
                            ? 'bg-primary/[0.03]'
                            : 'hover:bg-panel-bg/80'
                      } ${isExporting ? 'pointer-events-none opacity-65' : ''}`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isExporting}
                          aria-label={`Select ${rider.name}`}
                          onChange={() => toggleRider(rider.id)}
                          className="h-4 w-4 shrink-0 rounded border-border accent-primary"
                        />
                        <button
                          type="button"
                          onClick={() => setPreviewRiderId(rider.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-semibold text-foreground">{rider.name}</div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {rider.zoneName || 'Zamboanga City'}
                            {rider.mkb_id ? ` · ${rider.mkb_id}` : ''}
                          </div>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewRiderId(rider.id)}
                        aria-label={`Preview ${rider.name} DTR`}
                        title={`Preview ${rider.name} DTR`}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                          isPreviewing
                            ? 'border-primary bg-primary text-white'
                            : 'border-border bg-panel-bg text-muted-foreground hover:border-primary/40 hover:text-foreground'
                        }`}
                      >
                        <Eye className="h-3 w-3" />
                        <span>{isPreviewing ? 'Viewing' : 'Preview'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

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

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {errorMessage}
            </div>
          )}
        </div>

        {/* Right Live DTR Preview Panel */}
        <div className="flex min-h-[380px] flex-col overflow-hidden rounded-xl border border-border bg-panel-bg">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-white px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Live DTR Preview
              </div>
              <div className="truncate text-xs font-bold text-foreground">
                {activePreviewRider ? activePreviewRider.name : 'No rider selected'}
                {activePreviewRider?.mkb_id ? ` (${activePreviewRider.mkb_id})` : ''}
              </div>
            </div>

            {previewPool.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {previewPosition >= 0
                    ? `${previewPosition + 1} of ${previewPool.length}`
                    : 'Preview'}
                </span>
                <button
                  type="button"
                  onClick={() => stepPreview(-1)}
                  disabled={previewPool.length <= 1 || isLoadingPreview}
                  aria-label="Previous rider DTR preview"
                  className="rounded-md border border-border bg-white p-1 text-foreground transition hover:bg-panel-bg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepPreview(1)}
                  disabled={previewPool.length <= 1 || isLoadingPreview}
                  aria-label="Next rider DTR preview"
                  className="rounded-md border border-border bg-white p-1 text-foreground transition hover:bg-panel-bg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 sm:p-4">
            {isLoadingPreview ? (
              <div
                role="status"
                className="flex h-64 flex-col items-center justify-center gap-2 text-xs font-medium text-muted-foreground"
              >
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span>
                  Loading attendance records for{' '}
                  {parsedMonth ? `${parsedMonth.monthName} ${parsedMonth.year}` : 'selected month'}…
                </span>
              </div>
            ) : previewError ? (
              <div
                role="alert"
                className="flex h-64 flex-col items-center justify-center gap-3 px-4 text-center"
              >
                <p className="text-xs font-medium text-destructive">{previewError}</p>
                <button
                  type="button"
                  onClick={() => setReloadNonce((count) => count + 1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-panel-bg"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry Preview</span>
                </button>
              </div>
            ) : previewDocument ? (
              <DtrPaperPreview documentData={previewDocument} />
            ) : (
              <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
                Select a rider and month period to preview the Daily Time Record.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-panel-bg/60 px-4 py-3 sm:px-6">
        <div className="text-[11px] text-muted-foreground">
          {parsedMonth
            ? `${parsedMonth.monthName} ${parsedMonth.year} · Dual-copy A4 · Opens in new tab`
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
                : `Open ${selectedCount} DTR${selectedCount === 1 ? '' : 's'} (${formatSuffix})`}
            </span>
          </button>
        </div>
      </div>
    </RightDrawer>
  );
}
