import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Human } from '@vladmandic/human';
import { decode } from 'jpeg-js';
import { normalizeEmbedding, type FaceSample } from './face-policy.js';

const require = createRequire(import.meta.url);
const maxJpegBytes = 180_000;
const modelNames = new Set(['blazeface', 'facemesh', 'faceres', 'antispoof', 'liveness']);
type WeightSpecs = Parameters<Human['tf']['io']['decodeWeights']>[1];
let routerRegistered = false;

function registerModels(human: Human, directory: string, baseUrl: string) {
  if (routerRegistered) return;
  human.tf.io.registerLoadRouter((url: unknown) => {
    if (typeof url !== 'string' || !url.startsWith(baseUrl)) return null;
    const name = url.slice(baseUrl.length).replace(/\.json$/, '');
    if (!modelNames.has(name)) return null;
    return { load: async () => {
      const model = JSON.parse(await readFile(resolve(directory, `${name}.json`), 'utf8')) as {
        modelTopology: object; weightsManifest: { paths: string[]; weights: WeightSpecs }[];
        signature?: Record<string, unknown>;
      };
      const shards = await Promise.all(model.weightsManifest.flatMap(({ paths }) => paths.map((path) => {
        if (!/^[a-z0-9_.-]+\.bin$/i.test(path)) throw new Error('Ruta de pesos del modelo inválida');
        return readFile(resolve(directory, path));
      })));
      return {
        modelTopology: model.modelTopology,
        // FaceRes declares its embedding as an intermediate output in the graph signature.
        ...(model.signature && { signature: model.signature }),
        weightSpecs: model.weightsManifest.flatMap(({ weights }) => weights),
        weightData: Uint8Array.from(Buffer.concat(shards)).buffer,
      };
    } };
  });
  routerRegistered = true;
}

export interface FaceAnalyzer {
  analyze(images: Buffer[]): Promise<(FaceSample | null)[]>;
}

/** Analiza JPEG locales. Mantiene una sola inferencia en curso porque Human conserva estado por instancia. */
export class HumanFaceAnalyzer implements FaceAnalyzer {
  private human?: Promise<Human>;
  private queue: Promise<unknown> = Promise.resolve();

  private async init() {
    const entry = resolve(dirname(require.resolve('@vladmandic/human')), 'human.node-wasm.js');
    const local = createRequire(entry);
    const wasm = dirname(local.resolve('@tensorflow/tfjs-backend-wasm')) + sep;
    const modelDir = resolve(dirname(entry), '..', 'models');
    const models = pathToFileURL(modelDir + sep).href;
    const backend = require(entry) as { Human: typeof Human };
    const human = new backend.Human({
      backend: 'wasm', modelBasePath: models, wasmPath: wasm, cacheSensitivity: 0, warmup: 'none',
      cacheModels: false, async: false, softwareKernels: true, filter: { enabled: false },
      body: { enabled: false }, hand: { enabled: false }, gesture: { enabled: false },
      face: {
        enabled: true, detector: { maxDetected: 2, rotation: true, minConfidence: .6, skipFrames: 0, skipTime: 0 },
        mesh: { enabled: true }, iris: { enabled: false }, emotion: { enabled: false },
        description: { enabled: true, minConfidence: .5, skipFrames: 0, skipTime: 0 },
        antispoof: { enabled: true, skipFrames: 0, skipTime: 0 },
        liveness: { enabled: true, skipFrames: 0, skipTime: 0 },
      },
    });
    registerModels(human, modelDir, models);
    await human.init();
    await human.load();
    const loaded = human.models.stats().modelStats.filter((model) => model.loaded);
    if (human.tf.getBackend() !== 'wasm' || [...modelNames].some((name) => !loaded.some((model) => model.name === name))) {
      throw new Error('No se pudo iniciar el motor facial local');
    }
    return human;
  }

  // Las peticiones esperan su turno: la guía en pantalla no debe hacer fallar una checada.
  analyze(images: Buffer[]): Promise<(FaceSample | null)[]> {
    const result = this.queue.then(() => this.detect(images));
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async detect(images: Buffer[]): Promise<(FaceSample | null)[]> {
    if (!images.length || images.length > 5) throw new Error('Número de capturas inválido');
    this.human ??= this.init().catch((error: unknown) => {
      delete this.human;
      throw error;
    });
    const human = await this.human;
    const result: (FaceSample | null)[] = [];
    for (const image of images) {
      const pixels = decodeJpeg(image);
      if (!pixels) {
        result.push(null);
        continue;
      }
      const tensor = human.tf.tensor3d(pixels.data, [pixels.height, pixels.width, 3], 'int32');
      try {
        const { face } = await human.detect(tensor);
        const match = face.length === 1 ? face[0] : undefined;
        const embedding = match?.embedding && normalizeEmbedding(match.embedding);
        result.push(embedding && match?.rotation
          ? { embedding, yaw: match.rotation.angle.yaw, live: match.live ?? 0, real: match.real ?? 0, box: match.boxRaw } : null);
      } finally {
        tensor.dispose();
      }
    }
    return result;
  }
}

function decodeJpeg(image: Buffer) {
  if (image.length > maxJpegBytes || image[0] !== 0xff || image[1] !== 0xd8) return null;
  try {
    const pixels = decode(image, {
      useTArray: true, formatAsRGBA: false, tolerantDecoding: false, maxResolutionInMP: 1, maxMemoryUsageInMB: 32,
    });
    return pixels.width >= 96 && pixels.height >= 96 ? pixels : null;
  } catch {
    return null;
  }
}
