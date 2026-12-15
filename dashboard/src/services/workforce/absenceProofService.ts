import { supabase } from '../../lib/supabaseClient';

export const ABSENCE_PROOF_BUCKET = 'absence-proofs';
export const MAX_PROOF_BYTES = 524288;
const SIGNED_URL_TTL_SECONDS = 300;
const SIGNED_URL_CACHE_TTL_MS = 4 * 60 * 1000;

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();

export function clearAbsenceProofUrlCache(): void {
  signedUrlCache.clear();
}

function loadFileAsImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unable to read the selected image file.'));
    };
    img.src = objectUrl;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
      return;
    }
    try {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const match = /^data:(image\/jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        resolve(null);
        return;
      }
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      resolve(new Blob([bytes], { type: 'image/jpeg' }));
    } catch {
      resolve(null);
    }
  });
}

export async function compressAbsenceProofFile(
  file: File,
  maxDimension = 1080,
  quality = 0.72,
): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Select a valid image file (JPG, PNG, or WebP) as proof.');
  }

  try {
    const img = await loadFileAsImage(file);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width > 0 && height > 0 && typeof document !== 'undefined') {
      const longestEdge = Math.max(width, height);
      const scale = longestEdge > maxDimension ? maxDimension / longestEdge : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = await canvasToJpegBlob(canvas, quality);
        if (compressed && compressed.size > 0 && compressed.size <= MAX_PROOF_BYTES) {
          return compressed;
        }
        if (compressed && compressed.size > MAX_PROOF_BYTES) {
          const smaller = await canvasToJpegBlob(canvas, 0.5);
          if (smaller && smaller.size > 0 && smaller.size <= MAX_PROOF_BYTES) {
            return smaller;
          }
        }
      }
    }
  } catch (err) {
    if (file.size <= MAX_PROOF_BYTES) {
      return file;
    }
    throw err instanceof Error ? err : new Error('Unable to process proof image.');
  }

  if (file.size <= MAX_PROOF_BYTES) {
    return file;
  }

  throw new Error('Proof image exceeds the 500 KB upload limit even after compression.');
}

export async function uploadAbsenceRequestProof(input: {
  riderId: string;
  requestId: string;
  file: File;
}): Promise<string> {
  const { riderId, requestId, file } = input;
  if (!riderId || !requestId) {
    throw new Error('Missing Rider or request identifier for proof upload.');
  }

  const blob = await compressAbsenceProofFile(file);
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  const storagePath = `riders/${riderId}/${requestId}/proof.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(ABSENCE_PROOF_BUCKET)
    .upload(storagePath, blob, {
      upsert: true,
      contentType: blob.type || 'image/jpeg',
    });

  if (uploadError) {
    throw new Error(uploadError.message || 'Unable to upload proof photo.');
  }

  const { error: rpcError } = await supabase.rpc('attach_my_absence_request_proof', {
    p_request_id: requestId,
    p_storage_path: storagePath,
  });

  if (rpcError) {
    throw new Error(rpcError.message || 'Unable to link proof photo to the request.');
  }

  signedUrlCache.delete(storagePath);
  return storagePath;
}

export async function getAbsenceProofSignedUrl(path?: string | null): Promise<string | null> {
  if (!path) return null;
  const now = Date.now();
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  try {
    const { data, error } = await supabase.storage
      .from(ABSENCE_PROOF_BUCKET)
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
