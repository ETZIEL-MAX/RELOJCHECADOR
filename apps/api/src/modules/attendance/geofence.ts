import type { PunchStatus, PunchType } from '@relochecador/shared';

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (degrees: number) => degrees * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export interface GeofenceInput {
  branch: { lat: number; lng: number; radiusMeters: number; maxAccuracyMeters: number };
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
  const { branch, lat, lng, accuracy, now, recentPunches } = input;
  const distanceM = haversineMeters(branch.lat, branch.lng, lat, lng);
  const reject = (reason: string) => ({ status: 'REJECTED' as const, reason, distanceM });
  if (![lat, lng, accuracy, branch.lat, branch.lng, branch.radiusMeters, branch.maxAccuracyMeters, now.getTime()].every(Number.isFinite) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180 || Math.abs(branch.lat) > 90 || Math.abs(branch.lng) > 180 ||
      accuracy < 0 || branch.radiusMeters < 0 || branch.maxAccuracyMeters < 0) return reject('INVALID_LOCATION');
  if (accuracy > branch.maxAccuracyMeters) return reject('LOW_GPS_ACCURACY');
  if (distanceM > branch.radiusMeters) return reject('OUTSIDE_GEOFENCE');
  const prior = recentPunches.filter((p) => p.status !== 'REJECTED' && p.at.getTime() <= now.getTime());
  if (prior.some((p) => p.type === input.type && now.getTime() - p.at.getTime() < (input.duplicateWindowMs ?? 120_000))) {
    return reject('DUPLICATE_PUNCH');
  }
  const latest = prior.reduce<(typeof prior)[number] | undefined>((a, b) => !a || b.at > a.at ? b : a, undefined);
  if (latest) {
    const hours = (now.getTime() - latest.at.getTime()) / 3_600_000;
    const separation = haversineMeters(latest.lat, latest.lng, lat, lng);
    const km = Math.max(0, separation - accuracy - (latest.accuracy ?? 0)) / 1000;
    if (km > 0 && (hours === 0 || km / hours > (input.maxSpeedKmh ?? 200))) return reject('IMPOSSIBLE_JUMP');
  }
  return { status: 'OK', reason: null, distanceM };
}
