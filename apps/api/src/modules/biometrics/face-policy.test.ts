import { describe, expect, it } from 'vitest';
import { identifyFace1toN, stationPresencePolicy, verifyFace, type FaceSample } from './face-policy.js';
import { assessEnrollment } from './face-policy.js';

function descriptor(match = 1) {
  return [match, Math.sqrt(1 - match ** 2), ...Array<number>(1022).fill(0)];
}

function frame(yaw: number, options: Partial<FaceSample> = {}): FaceSample {
  return { embedding: descriptor(), yaw, live: .9, real: .92, ...options };
}

describe('registro facial', () => {
  it('acepta las tres poses y selecciona la foto frontal', () => {
    expect(assessEnrollment([frame(-.35), frame(0), frame(.35)]))
      .toEqual({ descriptors: [descriptor(), descriptor(), descriptor()], frontIndex: 1 });
  });

  it('identifica la foto o pose que debe repetirse', () => {
    expect(assessEnrollment([frame(0), null, frame(.35)]))
      .toEqual({ reason: 'UNREADABLE', photo: 2 });
    expect(assessEnrollment([frame(0), frame(-.35, { real: .47 }), frame(.35)]))
      .toEqual({ reason: 'LIVENESS', photo: 2 });
    expect(assessEnrollment([frame(0), frame(-.35), frame(.35, { embedding: descriptor(0) })]))
      .toEqual({ reason: 'DIFFERENT', photo: 3 });
    expect(assessEnrollment([frame(-.35), frame(.35), frame(.35)])).toEqual({ reason: 'FRONT' });
    expect(assessEnrollment([frame(0), frame(-.35), frame(-.35)])).toEqual({ reason: 'TURNS' });
  });
});

describe('política de verificación facial', () => {
  it('admite un giro pequeño, pero rechaza una foto estática y señales de suplantación bajas', () => {
    const candidates = [{ employeeId: 'e1', profileId: 'p1', templates: [descriptor()] }];
    expect(identifyFace1toN([frame(0), frame(.18), frame(0)], candidates, 'RIGHT', stationPresencePolicy)).toMatchObject({ kind: 'MATCHED' });
    expect(identifyFace1toN([frame(0), frame(0), frame(0)], candidates, 'RIGHT', stationPresencePolicy)).toMatchObject({ kind: 'LIVENESS_FAILED' });
    expect(identifyFace1toN([frame(0), frame(.18, { real: .1 }), frame(0)], candidates, 'RIGHT', stationPresencePolicy)).toMatchObject({ kind: 'LIVENESS_FAILED' });
  });
  it('acepta a una persona real con los puntajes que da una cámara normal', () => {
    // Valores medidos con el motor local en fotos auténticas: anti-foto 0.3-0.6 y frente levemente ladeada.
    const real = { live: .86, real: .39 };
    expect(verifyFace([frame(-.18, real), frame(-.36, real), frame(-.19, real)], [descriptor()], 'LEFT', stationPresencePolicy))
      .toMatchObject({ status: 'OK' });
  });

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

  it('identifica 1:N en tablet cuando hay un candidato claro y marca ambiguo si dos personas quedan muy cerca', () => {
    const observed = [frame(0), frame(-.35), frame(0)] as [FaceSample, FaceSample, FaceSample];
    const clear = identifyFace1toN(
      observed,
      [
        { employeeId: 'e1', profileId: 'p1', templates: [descriptor(1)] },
        { employeeId: 'e2', profileId: 'p2', templates: [descriptor(0)] },
      ],
      'LEFT',
    );
    expect(clear).toMatchObject({ kind: 'MATCHED', employeeId: 'e1', profileId: 'p1' });

    const close = identifyFace1toN(
      observed,
      [
        { employeeId: 'e1', profileId: 'p1', templates: [descriptor(0.95)] },
        { employeeId: 'e2', profileId: 'p2', templates: [descriptor(0.92)] },
      ],
      'LEFT',
    );
    expect(close).toEqual({ kind: 'AMBIGUOUS' });
    expect(identifyFace1toN(observed, [
      { employeeId: 'e1', profileId: 'p1', templates: [descriptor(0.95)] },
      { employeeId: 'e2', profileId: 'p2', templates: [descriptor(0.92)] },
    ], 'LEFT', stationPresencePolicy)).toMatchObject({ kind: 'MATCHED', employeeId: 'e1', decision: { status: 'REVIEW', reason: 'FACE_MATCH_UNCERTAIN' } });

    const review = identifyFace1toN(observed, [{ employeeId: 'e1', profileId: 'p1', templates: [descriptor(.51)] }], 'LEFT');
    expect(review).toMatchObject({ kind: 'MATCHED', decision: { status: 'REVIEW', reason: 'FACE_MATCH_UNCERTAIN' } });

    const none = identifyFace1toN(
      observed,
      [{ employeeId: 'e2', profileId: 'p2', templates: [descriptor(0)] }],
      'LEFT',
    );
    expect(none).toEqual({ kind: 'NO_MATCH' });
  });
});
