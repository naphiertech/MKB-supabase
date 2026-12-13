// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer';
import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDtrDocumentData, type DtrDocumentData } from './employeeDocument';
import { createBulkDtrPackage, downloadBulkDtrPackage, type BulkDtrProgress } from './bulkDtrExport';

function buildSampleDtr(riderName: string, zoneName = 'North Hub'): DtrDocumentData {
  return buildDtrDocumentData({
    riderName,
    riderRole: 'RIDER',
    zoneName,
    calendarDate: new Date('2026-08-01T00:00:00.000Z'),
    logs: [
      {
        date: '2026-08-03',
        timeIn: '2026-08-03T07:55:00+08:00',
        timeOut: '2026-08-03T17:10:00+08:00',
        hours: 8.2,
        status: 'present',
      },
    ],
  });
}

describe('bulk DTR export packaging', () => {
  beforeEach(() => {
    vi.stubGlobal('Blob', NodeBlob);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:dtr') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  it('throws when no rider DTR documents are provided', async () => {
    await expect(
      createBulkDtrPackage([], { format: 'merged-pdf', monthLabel: 'August_2026' }),
    ).rejects.toThrow('Select at least one rider to export DTR.');
  });

  it('returns single-pdf format directly when exporting 1 rider', async () => {
    const result = await createBulkDtrPackage([buildSampleDtr('Juan Dela Cruz')], {
      format: 'merged-pdf',
      monthLabel: 'August_2026',
    });

    expect(result.format).toBe('single-pdf');
    expect(result.generatedCount).toBe(1);
    expect(result.failures).toEqual([]);
    expect(result.filename).toBe('dtr_Juan_Dela_Cruz_August_2026.pdf');
    expect(result.blob.size).toBeGreaterThan(0);
  });

  it('merges multiple riders into one printable PDF with progress updates', async () => {
    const progress: BulkDtrProgress[] = [];
    const result = await createBulkDtrPackage(
      [buildSampleDtr('Juan Dela Cruz'), buildSampleDtr('Maria Santos')],
      {
        format: 'merged-pdf',
        monthLabel: 'August_2026',
        onProgress: (entry) => progress.push(entry),
      },
    );

    expect(result.format).toBe('merged-pdf');
    expect(result.generatedCount).toBe(2);
    expect(result.failures).toEqual([]);
    expect(result.filename).toBe('dtr_batch_August_2026.pdf');
    expect(progress).toHaveLength(2);
    const pdfBytes = new Uint8Array(await result.blob.arrayBuffer());
    const header = new TextDecoder().decode(pdfBytes.slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('packages multiple riders as a ZIP of individual PDFs with deduplicated filenames', async () => {
    const progress: BulkDtrProgress[] = [];
    const result = await downloadBulkDtrPackage(
      [
        buildSampleDtr('Juan Dela Cruz', 'Zone A'),
        buildSampleDtr('Juan Dela Cruz', 'Zone B'),
        buildSampleDtr('Maria Santos', 'Zone C'),
      ],
      {
        format: 'zip',
        monthLabel: 'August_2026',
        onProgress: (entry) => progress.push(entry),
      },
    );

    expect(result.format).toBe('zip');
    expect(result.generatedCount).toBe(3);
    expect(result.failures).toEqual([]);
    expect(result.filename).toBe('dtr_batch_August_2026.zip');
    expect(progress.some((item) => item.message.includes('Creating ZIP archive'))).toBe(true);

    const zip = await JSZip.loadAsync(new Uint8Array(await result.blob.arrayBuffer()));
    const entries = Object.keys(zip.files).sort();
    expect(entries).toEqual([
      'dtr_Juan_Dela_Cruz_August_2026.pdf',
      'dtr_Juan_Dela_Cruz_August_2026_2.pdf',
      'dtr_Maria_Santos_August_2026.pdf',
    ]);
  });
});
