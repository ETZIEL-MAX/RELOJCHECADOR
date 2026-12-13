import type { PunchStatus, PunchType, WorkMode } from '@relochecador/shared';

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export interface GeofenceBranch {
  lat: number;
  lng: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
}

export interface GeofenceInput {
  branch: GeofenceBranch;
  requireBranch?: boolean;
  allowedBranches?: ReadonlyArray<GeofenceBranch>;
  workMode?: WorkMode;
  targetSite?: { lat: number; lng: number; radiusMeters: number } | null;
  fakeGpsHeuristics?: boolean;
  lat: number;
  lng: number;
  accuracy: number;
  type: PunchType;
  now: Date;
  recentPunches: ReadonlyArray<{
    type: PunchType;
    status: PunchStatus;
    at: Date;
    lat: number;
    lng: number;
    accuracy?: number;
  }>;
  duplicateWindowMs?: number;
  maxSpeedKmh?: number;
}

export function evaluatePunchGeofence(input: GeofenceInput): {
  status: PunchStatus;
  reason: string | null;
  distanceM: number;
} {
  const { branch, allowedBranches, workMode = 'FIXED_BRANCH', targetSite, fakeGpsHeuristics = false, lat, lng, accuracy, now, recentPunches } = input;
  const distanceM = haversineMeters(branch.lat, branch.lng, lat, lng);
  const reject = (reason: string, d = distanceM) => ({ status: 'REJECTED' as const, reason, distanceM: d });

  if (
    ![lat, lng, accuracy, branch.lat, branch.lng, branch.radiusMeters, branch.maxAccuracyMeters, now.getTime()].every(Number.isFinite) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180 ||
    Math.abs(branch.lat) > 90 ||
    Math.abs(branch.lng) > 180 ||
    accuracy < 0 ||
    branch.radiusMeters < 0 ||
    branch.maxAccuracyMeters < 0
  ) {
    return reject('INVALID_LOCATION');
  }

  if (accuracy > branch.maxAccuracyMeters) return reject('LOW_GPS_ACCURACY');
  if (input.requireBranch && distanceM > branch.radiusMeters) return reject('OUTSIDE_GEOFENCE');

  // Visita a cliente con geocerca propia
  if ((input.type === 'VISIT_IN' || input.type === 'VISIT_OUT') && targetSite) {
    const siteDistance = haversineMeters(targetSite.lat, targetSite.lng, lat, lng);
    if (siteDistance > targetSite.radiusMeters) {
      return reject('OUTSIDE_CLIENT_GEOFENCE', siteDistance);
    }
  } else if (!input.requireBranch && workMode === 'FIXED_BRANCH') {
    if (distanceM > branch.radiusMeters) return reject('OUTSIDE_GEOFENCE');
  } else if (!input.requireBranch && workMode === 'MULTI_BRANCH') {
    const candidates = allowedBranches?.length ? allowedBranches : [branch];
    const distances = candidates.map((b) => ({
      distance: haversineMeters(b.lat, b.lng, lat, lng),
      radius: b.radiusMeters,
    }));
    const within = distances.some((d) => d.distance <= d.radius);
    if (!within) {
      const minD = Math.min(...distances.map((d) => d.distance));
      return reject('OUTSIDE_GEOFENCE', minD);
    }
  }

  const prior = recentPunches.filter((p) => p.status !== 'REJECTED' && p.at.getTime() <= now.getTime());
  if (prior.some((p) => p.type === input.type && now.getTime() - p.at.getTime() < (input.duplicateWindowMs ?? 120_000))) {
    return reject('DUPLICATE_PUNCH');
  }

  const latest = prior.reduce<(typeof prior)[number] | undefined>((a, b) => (!a || b.at > a.at ? b : a), undefined);
  if (latest) {
    const hours = (now.getTime() - latest.at.getTime()) / 3_600_000;
    const separation = haversineMeters(latest.lat, latest.lng, lat, lng);
    const km = Math.max(0, separation - accuracy - (latest.accuracy ?? 0)) / 1000;
    if (km > 0 && (hours === 0 || km / hours > (input.maxSpeedKmh ?? 200))) return reject('IMPOSSIBLE_JUMP');
  }

  if (fakeGpsHeuristics) {
    if (accuracy === 0) return { status: 'REVIEW', reason: 'SUSPICIOUS_GPS', distanceM };
    const repeatedExact = prior.some(
      (p) => p.lat === lat && p.lng === lng && now.getTime() - p.at.getTime() > 5 * 60_000,
    );
    if (repeatedExact) return { status: 'REVIEW', reason: 'SUSPICIOUS_GPS', distanceM };
  }

  return { status: 'OK', reason: null, distanceM };
}
