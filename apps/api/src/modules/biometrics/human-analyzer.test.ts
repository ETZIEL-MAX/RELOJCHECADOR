import { describe, expect, it } from 'vitest';
import { encode } from 'jpeg-js';
import { HumanFaceAnalyzer } from './human-analyzer.js';

describe('inferencia facial local', () => {
  it('carga los modelos WASM instalados y no confunde una imagen uniforme con un rostro', async () => {
    const pixels = new Uint8Array(128 * 128 * 4).fill(144);
    const image = encode({ width: 128, height: 128, data: pixels }, 75).data;
    await expect(new HumanFaceAnalyzer().analyze([image, Buffer.from('JPEG inválido')])).resolves.toEqual([null, null]);
  }, 15_000);
});
