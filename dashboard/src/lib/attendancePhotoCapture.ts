export interface CaptureCompressionOptions {
  maxDimension?: number;
  quality?: number;
}

const DEFAULT_MAX_DIMENSION = 360;
const DEFAULT_JPEG_QUALITY = 0.62;

/**
 * Captures and downscales the active webcam video frame to a lightweight JPEG
 * data URL suitable for Supabase Storage within free-tier size limits.
 */
export function captureCompressedFaceSnapshot(
  video: HTMLVideoElement | null,
  options: CaptureCompressionOptions = {},
): string | null {
  if (!video || !video.videoWidth || !video.videoHeight) {
    return null;
  }

  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options.quality ?? DEFAULT_JPEG_QUALITY;
  const longestEdge = Math.max(video.videoWidth, video.videoHeight);
  const scale = longestEdge > maxDimension ? maxDimension / longestEdge : 1;

  const targetWidth = Math.max(1, Math.round(video.videoWidth * scale));
  const targetHeight = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return dataUrl.startsWith('data:image/') ? dataUrl : null;
}

/**
 * Decodes a base64 image data URL synchronously into a binary Blob without fetch().
 */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:(image\/(?:jpeg|jpg|webp|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;

  try {
    const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}
