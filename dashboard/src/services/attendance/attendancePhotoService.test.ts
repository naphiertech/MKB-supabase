// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ATTENDANCE_CAPTURE_BUCKET,
  clearAttendanceCaptureUrlCache,
  getAttendanceCaptureSignedUrls,
  uploadAttendanceCapturePhoto,
} from './attendancePhotoService';

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  createSignedUrl: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('../../lib/supabaseClient', () => ({
  supabase: {
    storage: {
      from: vi.fn(() => ({
        upload: mocks.upload,
        createSignedUrl: mocks.createSignedUrl,
      })),
    },
    rpc: mocks.rpc,
  },
}));

describe('attendancePhotoService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAttendanceCaptureUrlCache();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    mocks.upload.mockResolvedValue({ error: null });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    mocks.createSignedUrl.mockImplementation(async (path: string) => ({
      data: { signedUrl: `https://signed.example.test/${path}` },
      error: null,
    }));
  });

  it('skips capture upload when offline or when log ID is offline-queued', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const offlineRes = await uploadAttendanceCapturePhoto({
      riderId: 'rider-1',
      attendanceLogId: 'log-1',
      eventType: 'time_in',
      snapshotDataUrl: 'data:image/jpeg;base64,aGVsbG8=',
    });
    expect(offlineRes).toBeNull();
    expect(mocks.upload).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    const queuedRes = await uploadAttendanceCapturePhoto({
      riderId: 'rider-1',
      attendanceLogId: 'offline-abc',
      eventType: 'time_in',
      snapshotDataUrl: 'data:image/jpeg;base64,aGVsbG8=',
    });
    expect(queuedRes).toBeNull();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('rejects oversized snapshots (>150 KB) before touching Supabase Storage', async () => {
    const oversizedPayload = 'A'.repeat(210_000); // >153,600 bytes decoded
    const res = await uploadAttendanceCapturePhoto({
      riderId: 'rider-1',
      attendanceLogId: 'log-1',
      eventType: 'time_in',
      snapshotDataUrl: `data:image/jpeg;base64,${oversizedPayload}`,
    });

    expect(res).toBeNull();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('uploads compressed JPEG to attendance-captures bucket and attaches path via RPC', async () => {
    const path = await uploadAttendanceCapturePhoto({
      riderId: 'rider-1',
      attendanceLogId: 'log-1',
      eventType: 'time_out',
      snapshotDataUrl: 'data:image/jpeg;base64,aGVsbG8=',
    });

    expect(path).toBe('riders/rider-1/log-1/time_out.jpg');
    expect(mocks.upload).toHaveBeenCalledWith(
      'riders/rider-1/log-1/time_out.jpg',
      expect.any(Blob),
      expect.objectContaining({ upsert: true, contentType: 'image/jpeg' }),
    );
    expect(mocks.rpc).toHaveBeenCalledWith('attach_my_attendance_photo', {
      p_attendance_log_id: 'log-1',
      p_event_type: 'time_out',
      p_storage_path: 'riders/rider-1/log-1/time_out.jpg',
    });
  });

  it('swallows storage or RPC failures cleanly so attendance never blocks', async () => {
    mocks.upload.mockResolvedValueOnce({ error: new Error('Bucket quota full') });
    const res = await uploadAttendanceCapturePhoto({
      riderId: 'rider-1',
      attendanceLogId: 'log-1',
      eventType: 'time_in',
      snapshotDataUrl: 'data:image/jpeg;base64,aGVsbG8=',
    });

    expect(res).toBeNull();
    expect(ATTENDANCE_CAPTURE_BUCKET).toBe('attendance-captures');
  });

  it('resolves and caches signed URLs for non-null capture paths', async () => {
    const first = await getAttendanceCaptureSignedUrls({
      timeInPath: 'riders/r1/l1/time_in.jpg',
      timeOutPath: null,
    });
    expect(first).toEqual({
      timeInUrl: 'https://signed.example.test/riders/r1/l1/time_in.jpg',
      timeOutUrl: null,
    });
    expect(mocks.createSignedUrl).toHaveBeenCalledTimes(1);

    const second = await getAttendanceCaptureSignedUrls({
      timeInPath: 'riders/r1/l1/time_in.jpg',
      timeOutPath: 'riders/r1/l1/time_out.jpg',
    });
    expect(second).toEqual({
      timeInUrl: 'https://signed.example.test/riders/r1/l1/time_in.jpg',
      timeOutUrl: 'https://signed.example.test/riders/r1/l1/time_out.jpg',
    });
    expect(mocks.createSignedUrl).toHaveBeenCalledTimes(2);
  });
});
