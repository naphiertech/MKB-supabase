// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createDetectionChain() {
  const descriptorTask = Promise.resolve(undefined);
  const landmarkTask = Object.assign(Promise.resolve(undefined), {
    withFaceDescriptor: vi.fn(() => descriptorTask),
  });
  return Object.assign(Promise.resolve(undefined), {
    withFaceLandmarks: vi.fn(() => landmarkTask),
  });
}

function installFaceApi() {
  const loadSsd = vi.fn().mockResolvedValue(undefined);
  const loadLandmarks = vi.fn().mockResolvedValue(undefined);
  const loadRecognition = vi.fn().mockResolvedValue(undefined);
  const detectSingleFace = vi.fn(() => createDetectionChain());
  const detectFaceLandmarks = vi.fn().mockResolvedValue([]);
  const computeFaceDescriptor = vi.fn().mockResolvedValue(new Float32Array(128));

  Object.assign(window, {
    faceapi: {
      nets: {
        ssdMobilenetv1: { loadFromUri: loadSsd },
        faceLandmark68Net: { loadFromUri: loadLandmarks },
        faceRecognitionNet: { loadFromUri: loadRecognition },
      },
      SsdMobilenetv1Options: class {},
      detectSingleFace,
      detectFaceLandmarks,
      computeFaceDescriptor,
      euclideanDistance: vi.fn(() => 0.2),
    },
  });

  return {
    loadSsd,
    loadLandmarks,
    loadRecognition,
    detectSingleFace,
    detectFaceLandmarks,
    computeFaceDescriptor,
  };
}

describe('biometric model lifecycle', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetModules();
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it('warms SSD, landmarks, recognition, and MediaPipe without retaining a descriptor', async () => {
    const faceApi = installFaceApi();
    const landmarker = { detectForVideo: vi.fn(() => ({ faceLandmarks: [] })) };
    const module = await import('./faceAi');

    await module.warmUpModels(landmarker as never);

    expect(faceApi.detectSingleFace).toHaveBeenCalledTimes(1);
    expect(faceApi.detectFaceLandmarks).toHaveBeenCalledTimes(1);
    expect(faceApi.computeFaceDescriptor).toHaveBeenCalledTimes(1);
    expect(landmarker.detectForVideo).toHaveBeenCalledTimes(1);
  });

  it('offers an idle boundary before every expensive representative warmup stage', async () => {
    const faceApi = installFaceApi();
    const landmarker = { detectForVideo: vi.fn(() => ({ faceLandmarks: [] })) };
    const module = await import('./faceAi') as typeof import('./faceAi') & {
      warmUpModels: (
        landmarker: never,
        options: { beforeStage: (stage: string) => Promise<void> },
      ) => Promise<void>;
    };
    const stages: string[] = [];

    await module.warmUpModels(landmarker as never, {
      beforeStage: async (stage) => { stages.push(stage); },
    });

    expect(stages).toEqual([
      'warmup_ssd',
      'warmup_landmarks',
      'warmup_descriptor',
      'warmup_mediapipe',
    ]);
    expect(faceApi.detectSingleFace).toHaveBeenCalledTimes(1);
    expect(faceApi.detectFaceLandmarks).toHaveBeenCalledTimes(1);
    expect(faceApi.computeFaceDescriptor).toHaveBeenCalledTimes(1);
  });

  it('stops optional warmup before the next heavy stage when foreground scanning takes priority', async () => {
    const faceApi = installFaceApi();
    const landmarker = { detectForVideo: vi.fn(() => ({ faceLandmarks: [] })) };
    const module = await import('./faceAi') as typeof import('./faceAi') & {
      warmUpModels: (
        landmarker: never,
        options: {
          beforeStage: (stage: string) => Promise<void>;
          canContinue: () => boolean;
        },
      ) => Promise<void>;
    };
    let foregroundRequested = false;

    await module.warmUpModels(landmarker as never, {
      beforeStage: async (stage) => {
        if (stage === 'warmup_landmarks') foregroundRequested = true;
      },
      canContinue: () => !foregroundRequested,
    });

    expect(faceApi.detectSingleFace).toHaveBeenCalledTimes(1);
    expect(faceApi.detectFaceLandmarks).not.toHaveBeenCalled();
    expect(faceApi.computeFaceDescriptor).not.toHaveBeenCalled();
    expect(landmarker.detectForVideo).not.toHaveBeenCalled();
  });

  it('keeps resident face-api weights loaded across transient release and reuse', async () => {
    const faceApi = installFaceApi();
    const module = await import('./faceAi');

    await module.loadFaceModels();
    await module.releaseBiometrics();
    await module.loadFaceModels();

    expect(faceApi.loadSsd).toHaveBeenCalledTimes(1);
    expect(faceApi.loadLandmarks).toHaveBeenCalledTimes(1);
    expect(faceApi.loadRecognition).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith(
      '[Face AI] loadFaceModels(): REUSING ALREADY LOADED face-api.js promise.'
    );
  });

  it('keeps the production descriptor invariants explicit', async () => {
    installFaceApi();
    const module = await import('./faceAi') as typeof import('./faceAi') & Record<string, unknown>;

    expect(module.FACE_MATCH_THRESHOLD).toBe(0.45);
    expect(module.FACE_DESCRIPTOR_LENGTH).toBe(128);
  });

  it('marks the owned inference canvas for frequent pixel readback', async () => {
    installFaceApi();
    const module = await import('./faceAi');
    const video = document.createElement('video');
    Object.defineProperties(video, {
      readyState: { configurable: true, value: 2 },
      videoWidth: { configurable: true, value: 640 },
      videoHeight: { configurable: true, value: 480 },
    });

    await module.detectFaceWithDetailsDownscaled(video);

    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledWith(
      '2d',
      { willReadFrequently: true },
    );
  });

  it('rejects uploaded images with zero or multiple faces and returns descriptor only for a single face', async () => {
    installFaceApi();
    const detectAllDescriptorsTask = vi.fn();
    const detectAllLandmarksTask = Object.assign(Promise.resolve([]), {
      withFaceDescriptors: detectAllDescriptorsTask,
    });
    const detectAllFaces = vi.fn(() => Object.assign(Promise.resolve([]), {
      withFaceLandmarks: vi.fn(() => detectAllLandmarksTask),
    }));
    Object.assign((window as unknown as { faceapi: object }).faceapi, { detectAllFaces });

    const module = await import('./faceAi');
    const img = document.createElement('img');

    detectAllDescriptorsTask.mockResolvedValueOnce([]);
    await expect(module.extractEnrollmentFaceDescriptor(img)).resolves.toEqual({
      status: 'no_face',
      descriptor: null,
    });

    detectAllDescriptorsTask.mockResolvedValueOnce([
      { descriptor: new Float32Array(128) },
      { descriptor: new Float32Array(128) },
    ]);
    await expect(module.extractEnrollmentFaceDescriptor(img)).resolves.toEqual({
      status: 'multiple_faces',
      descriptor: null,
    });

    const validDesc = new Float32Array(128).fill(0.12);
    detectAllDescriptorsTask.mockResolvedValueOnce([{ descriptor: validDesc }]);
    await expect(module.extractEnrollmentFaceDescriptor(img)).resolves.toEqual({
      status: 'ok',
      descriptor: validDesc,
    });
  });

  it('falls back to CPU MediaPipe delegate if GPU delegate initialization throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const forVisionTasks = vi.fn().mockResolvedValue({ wasmLoaderPath: 'local' });
    const cpuLandmarker = { close: vi.fn(), detectForVideo: vi.fn() };
    const createFromOptions = vi
      .fn()
      .mockRejectedValueOnce(new Error('WebGL unavailable'))
      .mockResolvedValueOnce(cpuLandmarker);

    vi.doMock('@mediapipe/tasks-vision', () => ({
      FilesetResolver: { forVisionTasks },
      FaceLandmarker: { createFromOptions },
    }));

    try {
      const module = await import('./faceAi');
      const instance = await module.loadMediaPipeLandmarker();

      expect(instance).toBe(cpuLandmarker);
      expect(createFromOptions).toHaveBeenCalledTimes(2);
      expect(createFromOptions.mock.calls[0]?.[1]?.baseOptions?.delegate).toBe('GPU');
      expect(createFromOptions.mock.calls[1]?.[1]?.baseOptions?.delegate).toBe('CPU');
    } finally {
      vi.doUnmock('@mediapipe/tasks-vision');
      warnSpy.mockRestore();
    }
  });
});
