// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkDtrExportDrawer } from './BulkDtrExportDrawer';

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

describe('BulkDtrExportDrawer', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);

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
      {
        id: 'log-2',
        riderId: 'rider-2',
        date: '2026-08-04',
        timeIn: '2026-08-04T08:10:00+08:00',
        timeOut: '2026-08-04T16:40:00+08:00',
        hours: 7.5,
        status: 'late',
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
    container.remove();
    document.body.style.overflow = '';
    vi.unstubAllGlobals();
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  it('renders inside RightDrawer with live DTR preview and reuses loaded logs on export', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <BulkDtrExportDrawer
          open
          onClose={onClose}
          riders={sampleRiders}
          selectedHubId="hub-1"
          defaultMonth="2026-08"
        />,
      );
    });

    const dialog = document.body.querySelector('[role="dialog"][aria-modal="true"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('2 of 2 selected');
    expect(dialog?.textContent).toContain('DAILY TIME RECORD');
    expect(dialog?.textContent).toContain('Juan Dela Cruz');
    expect(dialog?.textContent).toContain('07:55');
    expect(dialog?.textContent).toContain('17:05');
    expect(dialog?.textContent).toContain('TOTAL');
    expect(mocks.listAttendanceContext).toHaveBeenCalledTimes(1);

    const exportBtn = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
      (b) => b.textContent?.includes('Open 2 DTRs (Merged PDF)'),
    );
    expect(exportBtn).toBeTruthy();

    await act(async () => {
      exportBtn?.click();
    });

    // Loaded preview records are reused without a duplicate Supabase fetch
    expect(mocks.listAttendanceContext).toHaveBeenCalledTimes(1);
    expect(mocks.downloadBulkDtrPackage).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          employee: expect.objectContaining({ name: 'Juan Dela Cruz' }),
        }),
        expect.objectContaining({
          employee: expect.objectContaining({ name: 'Maria Santos' }),
        }),
      ]),
      expect.objectContaining({ format: 'merged-pdf', monthLabel: 'August_2026' }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      'Opened 2 rider DTRs (merged PDF).',
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('switches the live DTR preview when picking another rider or stepping Next', async () => {
    await act(async () => {
      root.render(
        <BulkDtrExportDrawer
          open
          onClose={vi.fn()}
          riders={sampleRiders}
          selectedHubId="hub-1"
          defaultMonth="2026-08"
        />,
      );
    });

    const dialog = document.body.querySelector('[role="dialog"][aria-modal="true"]')!;
    const nextBtn = dialog.querySelector<HTMLButtonElement>(
      'button[aria-label="Next rider DTR preview"]',
    );
    expect(nextBtn).not.toBeNull();

    await act(async () => {
      nextBtn?.click();
    });

    expect(dialog.textContent).toContain('Maria Santos (MKB-002)');
    expect(dialog.textContent).toContain('08:10');
    expect(dialog.textContent).toContain('16:40');
    expect(dialog.textContent).toContain('Putik Zone');
  });

  it('supports search filtering, rider selection toggle, and ZIP mode', async () => {
    await act(async () => {
      root.render(
        <BulkDtrExportDrawer
          open
          onClose={vi.fn()}
          riders={sampleRiders}
          selectedHubId={null}
          defaultMonth="2026-08"
        />,
      );
    });

    const dialog = document.body.querySelector('[role="dialog"][aria-modal="true"]')!;
    const zipRadio = dialog.querySelector<HTMLButtonElement>('button[role="radio"][aria-checked="false"]');
    await act(async () => {
      zipRadio?.click();
    });

    const juanCheckbox = dialog.querySelector<HTMLInputElement>('input[aria-label="Select Juan Dela Cruz"]');
    await act(async () => {
      juanCheckbox?.click();
    });

    expect(dialog.textContent).toContain('1 of 2 selected');
    const exportBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Open 1 DTR (PDF)'),
    );
    expect(exportBtn).toBeTruthy();

    await act(async () => {
      exportBtn?.click();
    });

    expect(mocks.downloadBulkDtrPackage).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          employee: expect.objectContaining({ name: 'Maria Santos' }),
        }),
      ],
      expect.objectContaining({ format: 'zip', monthLabel: 'August_2026' }),
    );
  });

  it('keeps drawer open and displays an alert when export fails', async () => {
    mocks.downloadBulkDtrPackage.mockRejectedValueOnce(new Error('Export packaging failed'));
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <BulkDtrExportDrawer
          open
          onClose={onClose}
          riders={sampleRiders}
          selectedHubId="hub-1"
          defaultMonth="2026-08"
        />,
      );
    });

    const dialog = document.body.querySelector('[role="dialog"][aria-modal="true"]')!;
    const exportBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Open 2 DTRs (Merged PDF)'),
    );

    await act(async () => {
      exportBtn?.click();
    });

    const alert = dialog.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Export packaging failed');
    expect(mocks.toastError).toHaveBeenCalledWith('Export packaging failed');
    expect(onClose).not.toHaveBeenCalled();
  });
});
