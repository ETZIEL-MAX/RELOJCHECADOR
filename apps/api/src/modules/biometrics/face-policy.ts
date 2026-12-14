export const faceModel = 'human-3.3.6/faceres';

export type FaceSample = {
  embedding: number[];
  yaw: number;
  live: number;
  real: number;
  /** Caja del rostro [x, y, ancho, alto] en proporción de la imagen. */
  box?: [number, number, number, number];
};

export type FaceDecision =
  | { status: 'OK'; reason: null; score: number; liveness: number }
  | { status: 'REJECTED'; reason: 'FACE_LIVENESS_FAILED' | 'FACE_MISMATCH'; score: number | null; liveness: number }
  | { status: 'REVIEW'; reason: 'FACE_MATCH_UNCERTAIN'; score: number; liveness: number };

export const defaultFacePolicy = {
  liveMin: .55, realMin: .6, matchMin: .6, reviewMin: .48,
  continuityMin: .55, frontalRadians: .16, turnRadians: .24,
};

// El anti-foto de Human varía mucho en caras auténticas (0.2 a 0.8 según cámara y luz), por eso estos mínimos son bajos.
// No sustituyen una prueba de presencia robusta.
export const quickPresencePolicy = { liveMin: .2, realMin: .25 };
// Checada de tres tomas (tablet y empleado): solo se mira de frente, sin mover la cabeza.
export const stationPresencePolicy = { ...defaultFacePolicy, ...quickPresencePolicy, frontalRadians: .25,
  // Sin revisión de RH: aprueba o pide repetir, y entre dos rostros parecidos toma el más cercano.
  matchMin: .55, reviewMin: .55, marginMin: 0 };

type FacePolicy = typeof defaultFacePolicy;

export function normalizeEmbedding(values: number[]) {
  if (values.length !== 1024 || values.some((value) => !Number.isFinite(value))) return null;
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return norm > 0 && Number.isFinite(norm) ? values.map((value) => value / norm) : null;
}

function similarity(a: number[], b: number[]) {
  return Math.max(-1, Math.min(1, a.reduce((sum, value, index) => sum + value * b[index]!, 0)));
}

export type FaceGuide = 'OK' | 'NONE' | 'CLOSER' | 'BACK' | 'LEFT' | 'RIGHT' | 'UP' | 'DOWN' | 'TURN_LEFT' | 'TURN_RIGHT';

// Las direcciones son las que la persona ve en la vista previa, que está en espejo.
export function guideFace(sample: FaceSample | null | undefined): FaceGuide {
  if (!sample) return 'NONE';
  if (sample.box) {
    const [x, y, width, height] = sample.box;
    if (height < .25) return 'CLOSER';
    if (height > .9) return 'BACK';
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    if (centerX < .35) return 'LEFT';
    if (centerX > .65) return 'RIGHT';
    if (centerY < .3) return 'DOWN';
    if (centerY > .7) return 'UP';
  }
  if (sample.yaw < -.22) return 'TURN_RIGHT';
  if (sample.yaw > .22) return 'TURN_LEFT';
  return 'OK';
}

export function assessEnrollment(frames: (FaceSample | null)[], policy: FacePolicy = defaultFacePolicy) {
  if (frames.length < 3 || frames.length > 5) return { reason: 'INCOMPLETE' } as const;
  const descriptors: number[][] = [];
  let frontIndex = -1;
  let left = false;
  let right = false;
  for (const [index, frame] of frames.entries()) {
    const photo = index + 1;
    if (!frame || !Number.isFinite(frame.yaw)) return { reason: 'UNREADABLE', photo } as const;
    const vector = normalizeEmbedding(frame.embedding);
    if (!vector) return { reason: 'UNREADABLE', photo } as const;
    if (![frame.live, frame.real].every(Number.isFinite) ||
        frame.live < policy.liveMin || frame.live > 1 || frame.real < policy.realMin || frame.real > 1) {
      return { reason: 'LIVENESS', photo } as const;
    }
    if (descriptors.some((other) => similarity(other, vector) < policy.continuityMin)) {
      return { reason: 'DIFFERENT', photo } as const;
    }
    descriptors.push(vector);
    if (frontIndex === -1 && Math.abs(frame.yaw) <= policy.frontalRadians) frontIndex = index;
    if (frame.yaw <= -policy.turnRadians) left = true;
    if (frame.yaw >= policy.turnRadians) right = true;
  }
  if (frontIndex === -1) return { reason: 'FRONT' } as const;
  if (!left || !right) return { reason: 'TURNS' } as const;
  return { descriptors, frontIndex };
}

export function verifyFace(
  frames: [FaceSample, FaceSample, FaceSample], templates: number[][], policy: FacePolicy = defaultFacePolicy,
): FaceDecision {
  const [start, middle, end] = frames;
  const liveness = Math.min(...frames.flatMap(({ live, real }) => [live, real]).map((value) =>
    Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0));
  const failed = { status: 'REJECTED', reason: 'FACE_LIVENESS_FAILED', score: null, liveness } as const;
  if (frames.some(({ live, real, yaw }) => ![live, real, yaw].every(Number.isFinite) ||
      live < policy.liveMin || live > 1 || real < policy.realMin || real > 1)) return failed;
  if (Math.abs(start.yaw) > policy.frontalRadians || Math.abs(end.yaw) > policy.frontalRadians) return failed;
  const first = normalizeEmbedding(start.embedding);
  const second = normalizeEmbedding(middle.embedding);
  const last = normalizeEmbedding(end.embedding);
  if (!first || !second || !last ||
      Math.min(similarity(first, second), similarity(second, last), similarity(first, last)) < policy.continuityMin) return failed;
  const normalized = templates.flatMap((item) => {
    const template = normalizeEmbedding(item);
    return template ? [template] : [];
  });
  const score = Math.min(...[first, last].map((face) => Math.max(-1, ...normalized.map((template) => similarity(face, template)))));
  if (score >= policy.matchMin) return { status: 'OK', reason: null, score, liveness };
  if (score >= policy.reviewMin) return { status: 'REVIEW', reason: 'FACE_MATCH_UNCERTAIN', score, liveness };
  return { status: 'REJECTED', reason: 'FACE_MISMATCH', score, liveness };
}

export type FaceCandidate1toN = {
  employeeId: string;
  profileId: string;
  templates: number[][];
};

export type FaceIdentification1toN =
  | { kind: 'LIVENESS_FAILED'; decision: Extract<FaceDecision, { status: 'REJECTED' }> }
  | { kind: 'MATCHED'; employeeId: string; profileId: string; decision: Exclude<FaceDecision, { status: 'REJECTED' }> }
  | { kind: 'AMBIGUOUS' }
  | { kind: 'NO_MATCH' };

export function identifyFace1toN(
  frames: [FaceSample, FaceSample, FaceSample],
  candidates: ReadonlyArray<FaceCandidate1toN>,
  policy: FacePolicy & { marginMin?: number } = defaultFacePolicy,
): FaceIdentification1toN {
  const [start, middle, end] = frames;
  const liveness = Math.min(...frames.flatMap(({ live, real }) => [live, real]).map((value) =>
    Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0));
  const failed = { kind: 'LIVENESS_FAILED' as const, decision: { status: 'REJECTED' as const, reason: 'FACE_LIVENESS_FAILED' as const, score: null, liveness } };
  if (frames.some(({ live, real, yaw }) => ![live, real, yaw].every(Number.isFinite) ||
      live < policy.liveMin || live > 1 || real < policy.realMin || real > 1)) return failed;
  if (Math.abs(start.yaw) > policy.frontalRadians || Math.abs(end.yaw) > policy.frontalRadians) return failed;
  const first = normalizeEmbedding(start.embedding);
  const second = normalizeEmbedding(middle.embedding);
  const last = normalizeEmbedding(end.embedding);
  if (!first || !second || !last ||
      Math.min(similarity(first, second), similarity(second, last), similarity(first, last)) < policy.continuityMin) return failed;

  const scored = candidates
    .map((candidate) => {
      const normalized = candidate.templates.flatMap((item) => {
        const template = normalizeEmbedding(item);
        return template ? [template] : [];
      });
      const score = normalized.length
        ? Math.min(...[first, last].map((face) => Math.max(-1, ...normalized.map((template) => similarity(face, template)))))
        : -1;
      return { ...candidate, score };
    })
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  if (!top || top.score < policy.reviewMin) return { kind: 'NO_MATCH' };
  const runnerUp = scored[1];
  const marginMin = policy.marginMin ?? 0.08;
  if (runnerUp && top.score - runnerUp.score < marginMin) return { kind: 'AMBIGUOUS' };
  return {
    kind: 'MATCHED',
    employeeId: top.employeeId,
    profileId: top.profileId,
    decision: top.score >= policy.matchMin
      ? { status: 'OK', reason: null, score: top.score, liveness }
      : { status: 'REVIEW', reason: 'FACE_MATCH_UNCERTAIN', score: top.score, liveness },
  };
}
