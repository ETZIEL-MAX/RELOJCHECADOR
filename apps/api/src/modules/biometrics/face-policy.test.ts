import { describe, expect, it } from 'vitest';
import { guideFace, identifyFace1toN, stationPresencePolicy, verifyFace, type FaceSample } from './face-policy.js';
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
  it('acepta tres tomas de frente sin mover la cabeza y rechaza señales de suplantación bajas', () => {
    const candidates = [{ employeeId: 'e1', profileId: 'p1', templates: [descriptor()] }];
    expect(identifyFace1toN([frame(0), frame(.18), frame(0)], candidates, stationPresencePolicy)).toMatchObject({ kind: 'MATCHED' });
    expect(identifyFace1toN([frame(0), frame(0), frame(0)], candidates, stationPresencePolicy)).toMatchObject({ kind: 'MATCHED' });
    expect(identifyFace1toN([frame(0), frame(.18, { real: .1 }), frame(0)], candidates, stationPresencePolicy)).toMatchObject({ kind: 'LIVENESS_FAILED' });
  });
  it('acepta a una persona real con los puntajes que da una cámara normal', () => {
    // Valores medidos con el motor local en fotos auténticas: anti-foto 0.3-0.6 y frente levemente ladeada.
    const real = { live: .86, real: .39 };
    expect(verifyFace([frame(-.18, real), frame(-.02, real), frame(-.19, real)], [descriptor()], stationPresencePolicy))
      .toMatchObject({ status: 'OK' });
  });

  it('acepta la identidad registrada con las tres tomas', () => {
    expect(verifyFace([frame(0), frame(0), frame(.05)], [descriptor()]))
      .toMatchObject({ status: 'OK', score: 1, reason: null });
  });

  it('rechaza una toma final ladeada y la falta de confianza en antispoofing', () => {
    for (const frames of [[frame(0), frame(0), frame(.35)], [frame(0), frame(0, { real: .19 }), frame(0)],
      [frame(0), frame(0, { live: NaN }), frame(0)]] as [FaceSample, FaceSample, FaceSample][]) {
      expect(verifyFace(frames, [descriptor()])).toMatchObject({ status: 'REJECTED', reason: 'FACE_LIVENESS_FAILED' });
    }
  });

  it('no aprueba cambios de rostro en la secuencia y manda una similitud dudosa a revisión', () => {
    expect(verifyFace([frame(0), frame(.35, { embedding: descriptor(0) }), frame(0)], [descriptor()]))
      .toMatchObject({ status: 'REJECTED', reason: 'FACE_LIVENESS_FAILED' });
    const observed = [frame(0), frame(.35), frame(0)] as [FaceSample, FaceSample, FaceSample];
    expect(verifyFace(observed, [descriptor(.51)])).toMatchObject({ status: 'REVIEW', reason: 'FACE_MATCH_UNCERTAIN' });
    expect(verifyFace(observed, [descriptor(0)])).toMatchObject({ status: 'REJECTED', reason: 'FACE_MISMATCH' });
  });

  it('identifica 1:N en tablet cuando hay un candidato claro y marca ambiguo si dos personas quedan muy cerca', () => {
    const observed = [frame(0), frame(-.35), frame(0)] as [FaceSample, FaceSample, FaceSample];
    const clear = identifyFace1toN(
      observed,
      [
        { employeeId: 'e1', profileId: 'p1', templates: [descriptor(1)] },
        { employeeId: 'e2', profileId: 'p2', templates: [descriptor(0)] },
      ],
    );
    expect(clear).toMatchObject({ kind: 'MATCHED', employeeId: 'e1', profileId: 'p1' });

    const close = identifyFace1toN(
      observed,
      [
        { employeeId: 'e1', profileId: 'p1', templates: [descriptor(0.95)] },
        { employeeId: 'e2', profileId: 'p2', templates: [descriptor(0.92)] },
      ],
    );
    expect(close).toEqual({ kind: 'AMBIGUOUS' });
    expect(identifyFace1toN(observed, [
      { employeeId: 'e1', profileId: 'p1', templates: [descriptor(0.95)] },
      { employeeId: 'e2', profileId: 'p2', templates: [descriptor(0.92)] },
    ], stationPresencePolicy)).toMatchObject({ kind: 'MATCHED', employeeId: 'e1', decision: { status: 'OK' } });

    const review = identifyFace1toN(observed, [{ employeeId: 'e1', profileId: 'p1', templates: [descriptor(.51)] }]);
    expect(review).toMatchObject({ kind: 'MATCHED', decision: { status: 'REVIEW', reason: 'FACE_MATCH_UNCERTAIN' } });

    const none = identifyFace1toN(
      observed,
      [{ employeeId: 'e2', profileId: 'p2', templates: [descriptor(0)] }],
    );
    expect(none).toEqual({ kind: 'NO_MATCH' });
  });
});

describe('checada sin revisión de RH', () => {
  it('aprueba desde 0.55 de parecido y por debajo pide repetir', () => {
    const observed = [frame(0), frame(0), frame(0)] as [FaceSample, FaceSample, FaceSample];
    expect(verifyFace(observed, [descriptor(.56)], stationPresencePolicy)).toMatchObject({ status: 'OK' });
    expect(verifyFace(observed, [descriptor(.54)], stationPresencePolicy)).toMatchObject({ status: 'REJECTED', reason: 'FACE_MISMATCH' });
  });
});

describe('guía en pantalla', () => {
  it('indica hacia dónde mover el rostro según la vista en espejo', () => {
    const at = (x: number, y: number, size = .5, yaw = 0) =>
      guideFace(frame(yaw, { box: [x - size / 2, y - size / 2, size, size] }));
    expect(guideFace(null)).toBe('NONE');
    expect(at(.5, .5)).toBe('OK');
    expect(at(.5, .5, .15)).toBe('CLOSER');
    expect(at(.5, .5, .95)).toBe('BACK');
    expect([at(.2, .5), at(.8, .5), at(.5, .2), at(.5, .8)]).toEqual(['LEFT', 'RIGHT', 'DOWN', 'UP']);
    expect([at(.5, .5, .5, -.4), at(.5, .5, .5, .4)]).toEqual(['TURN_RIGHT', 'TURN_LEFT']);
  });
});
