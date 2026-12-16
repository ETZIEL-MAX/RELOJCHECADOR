import { describe, expect, it } from 'vitest';
import { evaluatePunch } from './geofence.js';

const now = new Date('2026-12-16T15:00:00Z');
const before = (seconds: number) => new Date(now.getTime() - seconds * 1000);

describe('reglas de la checada sin geolocalización', () => {
  it('acepta una checada sin ubicación', () => {
    expect(evaluatePunch({ type: 'IN', now, recentPunches: [] })).toEqual({ status: 'OK', reason: null, distanceM: null });
  });
  it('rechaza la misma checada repetida en menos de 2 minutos', () => {
    expect(evaluatePunch({ type: 'IN', now, recentPunches: [{ type: 'IN', status: 'OK', at: before(60) }] }))
      .toMatchObject({ status: 'REJECTED', reason: 'DUPLICATE_PUNCH' });
  });
  it('acepta otra checada, una rechazada anterior o una repetida pasado el plazo', () => {
    expect(evaluatePunch({ type: 'OUT', now, recentPunches: [{ type: 'IN', status: 'OK', at: before(60) }] }).status).toBe('OK');
    expect(evaluatePunch({ type: 'IN', now, recentPunches: [{ type: 'IN', status: 'REJECTED', at: before(60) }] }).status).toBe('OK');
    expect(evaluatePunch({ type: 'IN', now, recentPunches: [{ type: 'IN', status: 'OK', at: before(180) }] }).status).toBe('OK');
  });
});
