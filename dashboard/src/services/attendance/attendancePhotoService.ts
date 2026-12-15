import { dataUrlToBlob } from '../../lib/attendancePhotoCapture';
import { supabase } from '../../lib/supabaseClient';

export const ATTENDANCE_CAPTURE_BUCKET = 'attendance-captures';
export const MAX_CAPTURE_BYTES = 153600;
const SIGNED_URL_TTL_SECONDS = 300;
const SIGNED_URL_CACHE_TTL_MS = 4 * 60 * 1000;

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();

export function clearAttendanceCaptureUrlCache(): void {
  signedUrlCache.clear();
}

export async function uploadAttendanceCapturePhoto(input: {
  riderId: string;
  attendanceLogId: string;
  eventType: 'time_in' | 'time_out';
  snapshotDataUrl?: string | null;
}): Promise<string | null> {
  const { riderId, attendanceLogId, eventType, snapshotDataUrl } = input;
  if (!riderId || !attendanceLogId || attendanceLogId.startsWith('offline-')) {
    return null;
  }
  if (!snapshotDataUrl) {
    return null;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  try {
    const blob = dataUrlToBlob(snapshotDataUrl);
    if (!blob || blob.size === 0 || blob.size > MAX_CAPTURE_BYTES) {
      console.warn('[AttendancePhoto] Skipped capture upload: invalid or oversized image.', blob?.size);
      return null;
    }

    const storagePath = `riders/${riderId}/${attendanceLogId}/${eventType}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from(ATTENDANCE_CAPTURE_BUCKET)
      .upload(storagePath, blob, {
        upsert: true,
        contentType: blob.type || 'image/jpeg',
      });

    if (uploadError) {
      console.warn('[AttendancePhoto] Capture upload failed (non-blocking):', uploadError);
      return null;
    }

    const { error: rpcError } = await supabase.rpc('attach_my_attendance_photo', {
      p_attendance_log_id: attendanceLogId,
      p_event_type: eventType,
      p_storage_path: storagePath,
    });

    if (rpcError) {
      console.warn('[AttendancePhoto] Failed to attach capture path (non-blocking):', rpcError);
      return null;
    }

    signedUrlCache.delete(storagePath);
    return storagePath;
  } catch (err) {
    console.warn('[AttendancePhoto] Unexpected capture upload failure (non-blocking):', err);
    return null;
  }
}

async function resolveSignedUrl(path?: string | null): Promise<string | null> {
  if (!path) return null;
  const now = Date.now();
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  try {
    const { data, error } = await supabase.storage
      .from(ATTENDANCE_CAPTURE_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      return null;
    }

    signedUrlCache.set(path, {
      url: data.signedUrl,
      expiresAt: now + SIGNED_URL_CACHE_TTL_MS,
    });
    return data.signedUrl;
  } catch {
    return null;
  }
}

export async function getAttendanceCaptureSignedUrls(input: {
  timeInPath?: string | null;
  timeOutPath?: string | null;
}): Promise<{ timeInUrl: string | null; timeOutUrl: string | null }> {
  const [timeInUrl, timeOutUrl] = await Promise.all([
    resolveSignedUrl(input.timeInPath),
    resolveSignedUrl(input.timeOutPath),
  ]);
  return { timeInUrl, timeOutUrl };
}
