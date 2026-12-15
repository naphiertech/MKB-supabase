// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureCompressedFaceSnapshot, dataUrlToBlob } from './attendancePhotoCapture';

describe('attendancePhotoCapture', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns null when video element is null or has zero dimensions', () => {
    expect(captureCompressedFaceSnapshot(null)).toBeNull();
    expect(captureCompressedFaceSnapshot({ videoWidth: 0, videoHeight: 480 } as HTMLVideoElement)).toBeNull();
  });

  it('downscales oversized video frames to max 360px JPEG with requested quality', () => {
    const drawImage = vi.fn();
    const toDataURL = vi.fn(() => 'data:image/jpeg;base64,/9j/4AAQ');
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage })),
      toDataURL,
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'canvas') return mockCanvas as unknown as HTMLCanvasElement;
      return origCreateElement(tagName);
    });

    const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;
    const result = captureCompressedFaceSnapshot(video);

    expect(mockCanvas.width).toBe(360);
    expect(mockCanvas.height).toBe(203);
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 360, 203);
    expect(toDataURL).toHaveBeenCalledWith('image/jpeg', 0.62);
    expect(result).toBe('data:image/jpeg;base64,/9j/4AAQ');
  });

  it('decodes base64 image data URLs to a typed Blob without fetch and rejects invalid inputs', async () => {
    const blob = dataUrlToBlob('data:image/jpeg;base64,aGVsbG8=');
    expect(blob).not.toBeNull();
    expect(blob?.type).toBe('image/jpeg');
    expect(blob?.size).toBe(5);
    expect(dataUrlToBlob('https://example.com/photo.jpg')).toBeNull();
    expect(dataUrlToBlob('data:text/plain;base64,aGVsbG8=')).toBeNull();
  });
});
