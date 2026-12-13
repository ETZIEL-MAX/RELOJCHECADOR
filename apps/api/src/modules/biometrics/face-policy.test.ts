import { describe, expect, it } from 'vitest';
import { verifyFace, type FaceSample } from './face-policy.js';

function descriptor(match = 1) {
  return [match, Math.sqrt(1 - match ** 2), ...Array<number>(1022).fill(0)];
}

function frame(yaw: number, options: Partial<FaceSample> = {}): FaceSample {
  return { embedding: descriptor(), yaw, live: .9, real: .92, ...options };
}

describe('política de verificación facial', () => {
  it('acepta la identidad registrada con las tres poses de la prueba de vida', () => {
    expect(verifyFace([frame(0), frame(-.35), frame(.05)], [descriptor()], 'LEFT'))
      .toMatchObject({ status: 'OK', score: 1, reason: null });
  });

  it('rechaza el giro opuesto, el rostro estático y la falta de confianza en antispoofing', () => {
    for (const middle of [frame(.35), frame(0), frame(-.35, { real: .19 }), frame(-.35, { live: NaN })]) {
      expect(verifyFace([frame(0), middle, frame(0)], [descriptor()], 'LEFT'))
        .toMatchObject({ status: 'REJECTED', reason: 'FACE_LIVENESS_FAILED' });
    }
  });

  it('no aprueba cambios de rostro en la secuencia y manda una similitud dudosa a revisión', () => {
    expect(verifyFace([frame(0), frame(.35, { embedding: descriptor(0) }), frame(0)], [descriptor()], 'RIGHT'))
      .toMatchObject({ status: 'REJECTED', reason: 'FACE_LIVENESS_FAILED' });
    const observed = [frame(0), frame(.35), frame(0)] as [FaceSample, FaceSample, FaceSample];
    expect(verifyFace(observed, [descriptor(.51)], 'RIGHT')).toMatchObject({ status: 'REVIEW', reason: 'FACE_MATCH_UNCERTAIN' });
    expect(verifyFace(observed, [descriptor(0)], 'RIGHT')).toMatchObject({ status: 'REJECTED', reason: 'FACE_MISMATCH' });
  });
});
