// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ABSENCE_PROOF_BUCKET,
  clearAbsenceProofUrlCache,
  getAbsenceProofSignedUrl,
  uploadAbsenceRequestProof,
} from './absenceProofService';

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

describe('absenceProofService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAbsenceProofUrlCache();
    mocks.upload.mockResolvedValue({ error: null });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    mocks.createSignedUrl.mockImplementation(async (path: string) => ({
      data: { signedUrl: `https://signed.example.test/${path}` },
      error: null,
    }));
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:mock') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  it('rejects non-image files before touching Supabase Storage', async () => {
    const file = new File(['hello'], 'notes.pdf', { type: 'application/pdf' });
    await expect(
      uploadAbsenceRequestProof({ riderId: 'r1', requestId: 'req-1', file }),
    ).rejects.toThrow('Select a valid image file');
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('uploads proof to absence-proofs bucket and links path via RPC', async () => {
    const OrigImage = globalThis.Image;
    class ImmediateImage {
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        this.onload?.();
      }
    }
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: ImmediateImage });

    try {
      const file = new File(['abc'], 'medcert.jpg', { type: 'image/jpeg' });
      const path = await uploadAbsenceRequestProof({
        riderId: 'rider-1',
        requestId: 'req-1',
        file,
      });

      expect(ABSENCE_PROOF_BUCKET).toBe('absence-proofs');
      expect(path).toBe('riders/rider-1/req-1/proof.jpg');
      expect(mocks.upload).toHaveBeenCalledWith(
        'riders/rider-1/req-1/proof.jpg',
        expect.any(Blob),
        expect.objectContaining({ upsert: true, contentType: 'image/jpeg' }),
      );
      expect(mocks.rpc).toHaveBeenCalledWith('attach_my_absence_request_proof', {
        p_request_id: 'req-1',
        p_storage_path: 'riders/rider-1/req-1/proof.jpg',
      });
    } finally {
      Object.defineProperty(globalThis, 'Image', { configurable: true, value: OrigImage });
    }
  });

  it('caches signed URLs for valid proof paths', async () => {
    const url1 = await getAbsenceProofSignedUrl('riders/r1/req-1/proof.jpg');
    const url2 = await getAbsenceProofSignedUrl('riders/r1/req-1/proof.jpg');
    expect(url1).toBe('https://signed.example.test/riders/r1/req-1/proof.jpg');
    expect(url2).toBe(url1);
    expect(mocks.createSignedUrl).toHaveBeenCalledTimes(1);
    expect(await getAbsenceProofSignedUrl(null)).toBeNull();
  });
});
