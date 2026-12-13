// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkDtrExportModal } from './BulkDtrExportModal';

const mocks = vi.hoisted(() => ({
  listAttendanceContext: vi.fn(),
  downloadBulkDtrPackage: vi.fn(),
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../../services/attendance/attendanceContextService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/attendance/attendanceContextService')>();
  return {
    ...actual,
    listAttendanceContext: mocks.listAttendanceContext,
  };
});

vi.mock('../../lib/exports/bulkDtrExport', () => ({
  downloadBulkDtrPackage: mocks.downloadBulkDtrPackage,
}));

vi.mock('../../hooks/useToast', () => ({
  appToast: {
    success: mocks.toastSuccess,
    warning: mocks.toastWarning,
    error: mocks.toastError,
  },
}));

const sampleRiders = [
  { id: 'rider-1', name: 'Juan Dela Cruz', mkb_id: 'MKB-001', zoneName: 'Tetuan Zone' },
  { id: 'rider-2', name: 'Maria Santos', mkb_id: 'MKB-002', zoneName: 'Putik Zone' },
];

describe('BulkDtrExportModal', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mocks.listAttendanceContext.mockResolvedValue([
      {
        id: 'log-1',
        riderId: 'rider-1',
        date: '2026-08-03',
        timeIn: '2026-08-03T07:55:00+08:00',
        timeOut: '2026-08-03T17:05:00+08:00',
        hours: 8.1,
        status: 'present',
        contextCode: null,
      },
    ]);
    mocks.downloadBulkDtrPackage.mockResolvedValue({
      blob: new Blob(['pdf']),
      filename: 'dtr_batch_August_2026.pdf',
      format: 'merged-pdf',
      generatedCount: 2,
      failures: [],
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  it('defaults all riders selected and exports merged PDF in a single batch query', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <BulkDtrExportModal
          open
          onClose={onClose}
          riders={sampleRiders}
          selectedHubId="hub-1"
          defaultMonth="2026-08"
        />,
      );
    });

    expect(container.textContent).toContain('2 of 2 selected');
    const exportBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Export 2 DTRs (Merged PDF)'),
    );
    expect(exportBtn).toBeTruthy();

    await act(async () => {
      exportBtn?.click();
    });

    expect(mocks.listAttendanceContext).toHaveBeenCalledWith({
      fromDate: '2026-08-01',
      toDate: '2026-08-31',
      hubId: 'hub-1',
      riderId: undefined,
    });
    expect(mocks.downloadBulkDtrPackage).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ employee: expect.objectContaining({ name: 'Juan Dela Cruz' }) }),
        expect.objectContaining({ employee: expect.objectContaining({ name: 'Maria Santos' }) }),
      ]),
      expect.objectContaining({
        format: 'merged-pdf',
        monthLabel: 'August_2026',
      }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('supports filtering riders, switching to ZIP, and exporting 1 selected rider', async () => {
    await act(async () => {
      root.render(
        <BulkDtrExportModal
          open
          onClose={vi.fn()}
          riders={sampleRiders}
          selectedHubId={null}
          defaultMonth="2026-08"
        />,
      );
    });

    const zipRadio = Array.from(container.querySelectorAll<HTMLButtonElement>('button[role="radio"]')).find((b) =>
      b.textContent?.includes('ZIP Archive'),
    );
    expect(zipRadio).toBeTruthy();
    await act(async () => {
      zipRadio?.click();
    });

    // Uncheck first rider (Juan) using its checkbox
    const checkboxes = Array.from(container.querySelectorAll('input[type="checkbox"]'));
    // checkboxes[0] = Select all, checkboxes[1] = Juan, checkboxes[2] = Maria
    await act(async () => {
      (checkboxes[1] as HTMLInputElement).click();
    });

    expect(container.textContent).toContain('1 of 2 selected');
    const exportBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Export 1 DTR (PDF)'),
    );
    expect(exportBtn).toBeTruthy();

    await act(async () => {
      exportBtn?.click();
    });

    expect(mocks.listAttendanceContext).toHaveBeenCalledWith({
      fromDate: '2026-08-01',
      toDate: '2026-08-31',
      hubId: null,
      riderId: 'rider-2',
    });
    expect(mocks.downloadBulkDtrPackage).toHaveBeenCalledWith(
      [expect.objectContaining({ employee: expect.objectContaining({ name: 'Maria Santos' }) })],
      expect.objectContaining({ format: 'zip', monthLabel: 'August_2026' }),
    );
  });

  it('keeps modal open and renders alert banner if export fails', async () => {
    const onClose = vi.fn();
    mocks.listAttendanceContext.mockRejectedValueOnce(new Error('Network offline'));

    await act(async () => {
      root.render(
        <BulkDtrExportModal
          open
          onClose={onClose}
          riders={sampleRiders}
          selectedHubId="hub-1"
          defaultMonth="2026-08"
        />,
      );
    });

    const exportBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Export 2 DTRs'),
    );
    await act(async () => {
      exportBtn?.click();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Network offline');
    expect(mocks.toastError).toHaveBeenCalledWith('Network offline');
    expect(onClose).not.toHaveBeenCalled();
  });
});
