import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('biometric asset delivery', () => {
  it('removes the unused OpenCV bootstrap and pins compatible runtimes', () => {
    const index = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    const faceAi = readFileSync(resolve(process.cwd(), 'src/lib/faceAi.ts'), 'utf8');
    const packageJson = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };

    expect(index).not.toContain('opencv');
    expect(faceAi).not.toContain('@master');
    expect(faceAi).not.toContain('@mediapipe/tasks-vision@0.10.8');
    expect(faceAi).toContain('models/mediapipe/wasm');
    expect(faceAi).toContain('models/mediapipe/face_landmarker.task');
    expect(faceAi).not.toContain('storage.googleapis.com/mediapipe-models');
    const mediaPipeLoader = faceAi.slice(
      faceAi.indexOf('export async function loadMediaPipeLandmarker'),
      faceAi.indexOf('export function calculateMediaPipeEAR'),
    );
    expect(mediaPipeLoader).not.toContain('cdn.jsdelivr.net');
    expect(packageJson.dependencies['@mediapipe/tasks-vision']).toBe('0.10.35');
  });

  it('ships the complete pinned MediaPipe runtime files and Face Landmarker model', () => {
    const mediaPipeRoot = resolve(process.cwd(), 'public/models/mediapipe');
    const requiredAssets = [
      'wasm/vision_wasm_internal.js',
      'wasm/vision_wasm_internal.wasm',
      'wasm/vision_wasm_module_internal.js',
      'wasm/vision_wasm_module_internal.wasm',
      'wasm/vision_wasm_nosimd_internal.js',
      'wasm/vision_wasm_nosimd_internal.wasm',
      'face_landmarker.task',
    ];

    for (const asset of requiredAssets) {
      const path = resolve(mediaPipeRoot, asset);
      expect(existsSync(path), `${asset} should be bundled`).toBe(true);
      if (existsSync(path)) expect(readFileSync(path).byteLength, `${asset} should not be empty`).toBeGreaterThan(0);
    }
  });

  it('uses a versioned immutable model path without introducing Tiny Face Detector', () => {
    const faceAi = readFileSync(resolve(process.cwd(), 'src/lib/faceAi.ts'), 'utf8');
    const vercelPath = resolve(process.cwd(), 'vercel.json');

    expect(faceAi).toContain('/models/face-api-0.22.2/');
    expect(existsSync(resolve(process.cwd(), 'public/models/face-api-0.22.2/ssd_mobilenetv1_model-shard1'))).toBe(true);
    expect(existsSync(vercelPath)).toBe(true);
    const vercelConfig = JSON.parse(readFileSync(vercelPath, 'utf8')) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    expect(vercelConfig.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: '/models/face-api-0.22.2/(.*)',
          headers: expect.arrayContaining([
            expect.objectContaining({ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }),
          ]),
        }),
        expect.objectContaining({
          source: '/models/mediapipe/(.*)',
          headers: expect.arrayContaining([
            expect.objectContaining({ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }),
          ]),
        }),
        expect.objectContaining({
          source: '/models/face-api.min.js',
          headers: expect.arrayContaining([
            expect.objectContaining({ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }),
          ]),
        }),
      ]),
    );
    expect(faceAi.toLowerCase()).not.toContain('tinyfacedetector');
  });
});
