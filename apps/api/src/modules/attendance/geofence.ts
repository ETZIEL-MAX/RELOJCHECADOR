import type { PunchStatus, PunchType } from '@relochecador/shared';

/**
 * Versión sin geolocalización: no se mide dónde está la persona. La única regla propia de la checada
 * es no aceptar la misma checada dos veces seguidas en pocos minutos.
 */
export function evaluatePunch(input: {
  type: PunchType;
  now: Date;
  recentPunches: ReadonlyArray<{ type: PunchType; status: PunchStatus; at: Date }>;
  duplicateWindowMs?: number;
}): { status: PunchStatus; reason: string | null; distanceM: number | null } {
  const { type, now, recentPunches } = input;
  const duplicate = recentPunches.some((punch) =>
    punch.status !== 'REJECTED' && punch.type === type && punch.at.getTime() <= now.getTime()
    && now.getTime() - punch.at.getTime() < (input.duplicateWindowMs ?? 120_000));
  return duplicate
    ? { status: 'REJECTED', reason: 'DUPLICATE_PUNCH', distanceM: null }
    : { status: 'OK', reason: null, distanceM: null };
}
