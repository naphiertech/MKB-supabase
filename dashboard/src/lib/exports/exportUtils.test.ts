// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ExportUtilsModule = {
  formatManilaDate?: (value: string | number | Date, style?: 'long' | 'short' | 'iso') => string;
  formatManilaDateTime?: (value: string | number | Date) => string;
  formatDateRangeLabel?: (from: string, to: string, style?: 'long' | 'short' | 'iso') => string;
  formatCurrency?: (value: number) => string;
  formatPercentage?: (value: number, fractionDigits?: number) => string;
  safeFilenameFragment?: (value: string) => string;
  buildExportFilename?: (options: {
    prefix: string; identifier?: string; from?: string; to?: string; extension: string;
  }) => string;
  createCsvContent?: (rows: Array<Array<string | number | boolean | null | undefined>>, options?: { bom?: boolean }) => string;
  downloadBlob?: (blob: Blob, filename: string, options?: { csvRows?: Array<Array<string | number | boolean | null | undefined>> }) => void;
  downloadCsv?: (rows: Array<Array<string | number | boolean | null | undefined>>, filename: string) => void;
  printCurrentDocument?: () => void;
};

async function loadExportUtils(): Promise<ExportUtilsModule> {
  const modulePath = './exportUtils';
  try {
    return await import(/* @vite-ignore */ modulePath) as ExportUtilsModule;
  } catch {
    return {};
  }
}

beforeEach(() => {
  vi.stubGlobal('Blob', NodeBlob);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('shared export formatting', () => {
  it('uses Manila business dates consistently across UTC boundaries', async () => {
    const utils = await loadExportUtils();
    expect(typeof utils.formatManilaDate).toBe('function');
    expect(typeof utils.formatManilaDateTime).toBe('function');
    expect(typeof utils.formatDateRangeLabel).toBe('function');

    expect(utils.formatManilaDate?.('2026-08-14T16:30:00.000Z', 'long')).toBe('August 15, 2026');
    expect(utils.formatManilaDate?.('2026-08-15', 'iso')).toBe('2026-08-15');
    expect(utils.formatManilaDateTime?.('2026-08-14T16:30:00.000Z')).toContain('Aug 15, 2026');
    expect(utils.formatDateRangeLabel?.('2026-08-01', '2026-08-15', 'long'))
      .toBe('August 01, 2026 – August 15, 2026');
  });

  it('normalizes money, percentages, and metadata-rich filenames', async () => {
    const utils = await loadExportUtils();
    expect(utils.formatCurrency?.(1234.5)).toBe('₱1,234.50');
    expect(utils.formatPercentage?.(0.875)).toBe('88%');
    expect(utils.safeFilenameFragment?.(' MKB/2009: Juan*Rider? ')).toBe('MKB-2009_Juan-Rider');
    expect(utils.buildExportFilename?.({
      prefix: 'payslip', identifier: 'MKB/2009', from: '2026-08-01', to: '2026-08-15', extension: '.xlsx',
    })).toBe('payslip_MKB-2009_2026-08-01_to_2026-08-15.xlsx');
  });

  it('creates BOM-prefixed RFC-style CSV with null, quote, comma, and newline handling', async () => {
    const utils = await loadExportUtils();
    expect(typeof utils.createCsvContent).toBe('function');
    expect(utils.createCsvContent?.([
      ['Plain', 'Comma', 'Quote', 'Newline', 'Null'],
      ['value', 'A,B', 'He said "Hi"', 'line 1\nline 2', null],
    ])).toBe('\uFEFFPlain,Comma,Quote,Newline,Null\r\nvalue,"A,B","He said ""Hi""","line 1\nline 2",');
  });

  it('neutralizes CSV formula injection payloads while keeping plain negative numbers intact', async () => {
    const utils = await loadExportUtils();
    expect(utils.createCsvContent?.([
      ['=SUM(A1)', '+cmd|calc', '-cmd|calc', '@SUM(1+1)', '\t=1', -42.5],
    ], { bom: false })).toBe("'=SUM(A1),'+cmd|calc,'-cmd|calc,'@SUM(1+1),'\t=1,-42.5");
  });
});

describe('shared browser export actions', () => {
  it('opens PDF exports in a preview tab with download link and revokes URL on unload', async () => {
    vi.useFakeTimers();
    const utils = await loadExportUtils();
    const createObjectURL = vi.fn(() => 'blob:pdf-preview');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });

    let writtenHtml = '';
    const listeners: Record<string, Array<() => void>> = {};
    const mockPopup = {
      document: {
        open: vi.fn(),
        write: vi.fn((html: string) => {
          writtenHtml += html;
        }),
        close: vi.fn(),
      },
      addEventListener: vi.fn((event: string, cb: () => void) => {
        listeners[event] = listeners[event] ?? [];
        listeners[event].push(cb);
      }),
    };
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(mockPopup as unknown as Window);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    utils.downloadBlob?.(blob as Blob, 'dtr_report.pdf');

    expect(openSpy).toHaveBeenCalledWith('', '_blank');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(click).not.toHaveBeenCalled();
    expect(mockPopup.document.open).toHaveBeenCalledTimes(1);
    expect(mockPopup.document.close).toHaveBeenCalledTimes(1);
    expect(writtenHtml).toContain('<iframe id="preview-frame" class="pdf-frame" src="blob:pdf-preview" title="dtr_report.pdf"></iframe>');
    expect(writtenHtml).toContain('download="dtr_report.pdf"');
    expect(writtenHtml).toContain('>Print</button>');

    await vi.runAllTimersAsync();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    listeners.beforeunload?.forEach((cb) => cb());
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:pdf-preview');
  });

  it('opens CSV exports as an HTML-escaped table preview tab with Download action', async () => {
    const utils = await loadExportUtils();
    const createObjectURL = vi.fn(() => 'blob:csv-preview');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });

    let writtenHtml = '';
    const mockPopup = {
      document: {
        open: vi.fn(),
        write: vi.fn((html: string) => {
          writtenHtml += html;
        }),
        close: vi.fn(),
      },
      addEventListener: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(mockPopup as unknown as Window);

    utils.downloadCsv?.(
      [
        ['Rider', 'Status'],
        ['<script>alert(1)</script>', 'Present'],
      ],
      'attendance.csv',
    );

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(writtenHtml).toContain('<table><thead><tr><th>Rider</th><th>Status</th></tr></thead>');
    expect(writtenHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(writtenHtml).not.toContain('<script>alert(1)</script>');
    expect(writtenHtml).toContain('download="attendance.csv"');
  });

  it('opens binary archive/XLSX exports in a preview card with explicit Download button', async () => {
    const utils = await loadExportUtils();
    const createObjectURL = vi.fn(() => 'blob:zip-preview');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });

    let writtenHtml = '';
    const mockPopup = {
      document: {
        open: vi.fn(),
        write: vi.fn((html: string) => {
          writtenHtml += html;
        }),
        close: vi.fn(),
      },
      addEventListener: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(mockPopup as unknown as Window);

    const blob = new Blob(['PK\x03\x04'], { type: 'application/zip' });
    utils.downloadBlob?.(blob as Blob, 'dtr_batch_December_2026.zip');

    expect(writtenHtml).toContain('ZIP DOCUMENT');
    expect(writtenHtml).toContain('download="dtr_batch_December_2026.zip"');
    expect(writtenHtml).toContain('Download ZIP');
  });

  it('falls back to one direct anchor download when popup is blocked and revokes object URL', async () => {
    vi.useFakeTimers();
    const utils = await loadExportUtils();
    expect(typeof utils.downloadBlob).toBe('function');
    const createObjectURL = vi.fn(() => 'blob:shared-export');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    vi.spyOn(window, 'open').mockReturnValue(null);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const blob = new Blob(['content'], { type: 'text/plain' });
    utils.downloadBlob?.(blob as Blob, 'report.csv');

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download="report.csv"]')).toBeNull();
    await vi.runAllTimersAsync();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:shared-export');
  });

  it('provides a single print entry point', async () => {
    const utils = await loadExportUtils();
    expect(typeof utils.printCurrentDocument).toBe('function');
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    utils.printCurrentDocument?.();
    expect(print).toHaveBeenCalledTimes(1);
  });
});
