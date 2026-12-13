import { Capacitor } from '@capacitor/core';
import { saveAndShareNativeBlob } from './nativeFileShare';

export type ExportCell = string | number | boolean | null | undefined;

export const EXPORT_MIME_TYPES = {
  csv: 'text/csv;charset=utf-8;',
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

const MANILA_TIME_ZONE = 'Asia/Manila';

function exportDate(value: string | number | Date): Date {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00+08:00`);
  }
  return value instanceof Date ? value : new Date(value);
}

export function formatManilaDate(
  value: string | number | Date,
  style: 'long' | 'short' | 'iso' = 'long'
): string {
  const date = exportDate(value);
  if (!Number.isFinite(date.getTime())) return '—';
  if (style === 'iso') {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: MANILA_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date);
  }
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TIME_ZONE,
    year: 'numeric',
    month: style === 'long' ? 'long' : 'short',
    day: '2-digit',
  }).format(date);
}

export function formatManilaDateTime(value: string | number | Date): string {
  const date = exportDate(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TIME_ZONE,
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).format(date);
}

export function formatDateRangeLabel(
  from: string,
  to: string,
  style: 'long' | 'short' | 'iso' = 'long'
): string {
  return `${formatManilaDate(from, style)} – ${formatManilaDate(to, style)}`;
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency', currency: 'PHP', currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

export function formatPercentage(value: number, fractionDigits = 0): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'percent', minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits,
  }).format(Number(value) || 0);
}

export function safeFilenameFragment(value: string): string {
  return String(value ?? '')
    .trim()
    .split('')
    .filter(character => character.charCodeAt(0) >= 32)
    .join('')
    .replace(/\s+/g, '_')
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/-+_/g, '_')
    .replace(/_+-/g, '_')
    .replace(/-{2,}/g, '-')
    .replace(/_{2,}/g, '_')
    .replace(/^[-_.]+|[-_.]+$/g, '') || 'export';
}

export function buildExportFilename(options: {
  prefix: string;
  identifier?: string;
  from?: string;
  to?: string;
  extension: string;
}): string {
  const parts = [safeFilenameFragment(options.prefix)];
  if (options.identifier) parts.push(safeFilenameFragment(options.identifier));
  if (options.from && options.to) {
    parts.push(formatManilaDate(options.from, 'iso'), 'to', formatManilaDate(options.to, 'iso'));
  } else if (options.from) {
    parts.push(formatManilaDate(options.from, 'iso'));
  }
  const extension = safeFilenameFragment(options.extension.replace(/^\./, '')).toLowerCase();
  return `${parts.join('_')}.${extension}`;
}

export function csvEscape(value: ExportCell): string {
  const text = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)
    ? `'${text}`
    : text;
  return /[",\n\r]/.test(neutralized) ? `"${neutralized.replace(/"/g, '""')}"` : neutralized;
}

export function createCsvContent(
  rows: ExportCell[][],
  options: { bom?: boolean } = { bom: true }
): string {
  const content = rows.map(row => row.map(csvEscape).join(',')).join('\r\n');
  return `${options.bom === false ? '' : '\uFEFF'}${content}`;
}

const MAX_PREVIEW_CSV_ROWS = 500;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function resolveExportBadge(filename: string, mimeType: string): string {
  if (mimeType === EXPORT_MIME_TYPES.pdf || /\.pdf$/i.test(filename)) return 'PDF';
  if (mimeType.startsWith('text/csv') || /\.csv$/i.test(filename)) return 'CSV';
  if (mimeType === EXPORT_MIME_TYPES.xlsx || /\.xlsx$/i.test(filename)) return 'XLSX';
  if (mimeType === 'application/zip' || /\.zip$/i.test(filename)) return 'ZIP';
  return 'FILE';
}

function buildCsvPreviewMarkup(csvRows: ExportCell[][]): string {
  if (csvRows.length === 0) {
    return '<div class="card"><p class="muted">No rows in CSV export.</p></div>';
  }
  const [headerRow, ...bodyRows] = csvRows;
  const visibleRows = bodyRows.slice(0, MAX_PREVIEW_CSV_ROWS);
  const truncatedCount = bodyRows.length - visibleRows.length;

  const headerHtml = headerRow
    .map(cell => `<th>${escapeHtml(String(cell ?? ''))}</th>`)
    .join('');
  const bodyHtml = visibleRows
    .map(row => `<tr>${row.map(cell => `<td>${escapeHtml(String(cell ?? ''))}</td>`).join('')}</tr>`)
    .join('');
  const truncationNote = truncatedCount > 0
    ? `<div class="note">Showing first ${MAX_PREVIEW_CSV_ROWS} of ${bodyRows.length} rows. Click <strong>Download</strong> for the complete CSV file.</div>`
    : '';

  return `<div class="csv-wrap">${truncationNote}<div class="table-scroll"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div></div>`;
}

export function buildExportPreviewHtml(options: {
  fileUrl: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  csvRows?: ExportCell[][];
}): string {
  const { fileUrl, filename, mimeType, sizeBytes, csvRows } = options;
  const safeUrl = escapeHtml(fileUrl);
  const safeName = escapeHtml(filename);
  const badge = resolveExportBadge(filename, mimeType);
  const sizeLabel = formatByteSize(sizeBytes);
  const isPdf = badge === 'PDF';
  const isCsv = badge === 'CSV' && Array.isArray(csvRows);

  const printButton = isPdf
    ? `<button type="button" class="btn btn-secondary" onclick="var f=document.getElementById('preview-frame');if(f&&f.contentWindow){f.contentWindow.focus();f.contentWindow.print();}">Print</button>`
    : isCsv
      ? `<button type="button" class="btn btn-secondary" onclick="window.print()">Print</button>`
      : '';

  let bodyMarkup = '';
  if (isPdf) {
    bodyMarkup = `<iframe id="preview-frame" class="pdf-frame" src="${safeUrl}" title="${safeName}"></iframe>`;
  } else if (isCsv && csvRows) {
    bodyMarkup = buildCsvPreviewMarkup(csvRows);
  } else {
    const kindHint = badge === 'XLSX'
      ? 'Excel workbooks cannot be rendered natively in a browser tab.'
      : badge === 'ZIP'
        ? 'ZIP archives cannot be expanded inline in a browser tab.'
        : 'This file format cannot be rendered inline in a browser tab.';
    bodyMarkup = `<div class="center-stage"><div class="card"><div class="card-badge">${escapeHtml(badge)} DOCUMENT</div><h1 class="card-title">${safeName}</h1><p class="card-meta">${escapeHtml(sizeLabel)} · Ready to save</p><p class="muted">${kindHint} Click Download below to save it to your device.</p><a class="btn btn-primary" href="${safeUrl}" download="${safeName}">Download ${escapeHtml(badge)}</a></div></div>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeName} — MKBRiderTrack Export Preview</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; height: 100%; background: #f7f6f3; color: #1c1917; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body { display: flex; flex-direction: column; min-height: 100vh; }
  .toolbar { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; background: #ffffff; border-bottom: 1px solid #d5d0c8; }
  .meta { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .badge { flex-shrink: 0; padding: 2px 8px; border-radius: 999px; background: #fff3e6; border: 1px solid #f0cfa8; color: #b85a00; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; }
  .filename { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .size { flex-shrink: 0; font-size: 12px; color: #78716c; }
  .actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-radius: 8px; padding: 7px 14px; font-size: 12px; font-weight: 700; text-decoration: none; cursor: pointer; border: 1px solid transparent; }
  .btn-primary { background: #b85a00; color: #ffffff; }
  .btn-primary:hover { background: #9a4b00; }
  .btn-secondary { background: #ffffff; color: #1c1917; border-color: #d5d0c8; }
  .btn-secondary:hover { background: #f7f6f3; }
  .pdf-frame { flex: 1; width: 100%; height: calc(100vh - 53px); border: 0; background: #52525b; }
  .csv-wrap { flex: 1; padding: 16px; overflow: auto; }
  .note { margin-bottom: 10px; padding: 8px 12px; border-radius: 8px; background: #fff7ed; border: 1px solid #fed7aa; font-size: 12px; color: #9a3412; }
  .table-scroll { background: #ffffff; border: 1px solid #d5d0c8; border-radius: 10px; overflow: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 7px 10px; border-bottom: 1px solid #e7e5e4; border-right: 1px solid #f5f5f4; text-align: left; white-space: nowrap; }
  th { position: sticky; top: 0; background: #f7f6f3; font-weight: 700; color: #1c1917; border-bottom: 1px solid #d5d0c8; }
  .center-stage { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; }
  .card { max-width: 460px; width: 100%; background: #ffffff; border: 1px solid #d5d0c8; border-radius: 14px; padding: 28px 24px; text-align: center; box-shadow: 0 4px 16px rgba(28,25,23,0.06); }
  .card-badge { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #fff3e6; border: 1px solid #f0cfa8; color: #b85a00; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; margin-bottom: 12px; }
  .card-title { margin: 0 0 6px; font-size: 15px; font-weight: 700; word-break: break-word; }
  .card-meta { margin: 0 0 12px; font-size: 12px; color: #78716c; }
  .muted { margin: 0 0 18px; font-size: 13px; line-height: 1.5; color: #57534e; }
  @media print { .toolbar { display: none; } .csv-wrap { padding: 0; } }
</style>
</head>
<body>
  <header class="toolbar">
    <div class="meta">
      <span class="badge">${escapeHtml(badge)}</span>
      <span class="filename" title="${safeName}">${safeName}</span>
      <span class="size">${escapeHtml(sizeLabel)}</span>
    </div>
    <div class="actions">
      ${printButton}
      <a class="btn btn-primary" href="${safeUrl}" download="${safeName}">Download</a>
    </div>
  </header>
  ${bodyMarkup}
</body>
</html>`;
}

export function downloadBlob(
  blob: Blob,
  filename: string,
  options?: { csvRows?: ExportCell[][] }
): void {
  if (typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform()) {
    void saveAndShareNativeBlob(blob, filename);
    return;
  }
  const url = URL.createObjectURL(blob);

  let previewWindow: Window | null = null;
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    try {
      previewWindow = window.open('', '_blank');
    } catch {
      previewWindow = null;
    }
  }

  if (previewWindow && previewWindow.document) {
    const html = buildExportPreviewHtml({
      fileUrl: url,
      filename,
      mimeType: blob.type || '',
      sizeBytes: blob.size ?? 0,
      csvRows: options?.csvRows,
    });
    previewWindow.document.open();
    previewWindow.document.write(html);
    previewWindow.document.close();
    previewWindow.addEventListener?.('beforeunload', () => URL.revokeObjectURL(url), { once: true });
    return;
  }

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadCsv(rows: ExportCell[][], filename: string): void {
  downloadBlob(
    new Blob([createCsvContent(rows)], { type: EXPORT_MIME_TYPES.csv }),
    filename,
    { csvRows: rows }
  );
}

export function printCurrentDocument(): void {
  window.print();
}

export function printPdfBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.title = 'Printable business document';
  frame.style.position = 'fixed';
  frame.style.width = '1px';
  frame.style.height = '1px';
  frame.style.opacity = '0';
  frame.style.pointerEvents = 'none';
  frame.src = url;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  };
  document.body.appendChild(frame);
}
