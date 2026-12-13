import { describe, expect, it } from 'vitest';
import { evaluatePunchGeofence, haversineMeters } from './geofence.js';

describe('haversineMeters', () => {
  it('devuelve 0 para el mismo punto', () => {
    expect(haversineMeters(19.432608, -99.133209, 19.432608, -99.133209)).toBe(0);
  });

  it('calcula distancia real en metros (Zócalo a Bellas Artes ~720 m)', () => {
    const d = haversineMeters(19.432608, -99.133209, 19.4352, -99.1412);
    expect(d).toBeGreaterThan(800);
    expect(d).toBeLessThan(950);
  });
});

describe('evaluatePunchGeofence', () => {
  const branch = { lat: 19.432608, lng: -99.133209, radiusMeters: 100, maxAccuracyMeters: 80 };
  const now = new Date('2026-12-12T15:00:00.000Z');

  it('rechaza coordenadas o precisión inválidas', () => {
    const res = evaluatePunchGeofence({ branch, lat: NaN, lng: -99, accuracy: 10, type: 'IN', now, recentPunches: [] });
    expect(res).toMatchObject({ status: 'REJECTED', reason: 'INVALID_LOCATION' });
  });

  it('no considera rechazos previos como duplicados', () => {
    const res = evaluatePunchGeofence({
      branch, lat: branch.lat, lng: branch.lng, accuracy: 10, type: 'IN', now,
      recentPunches: [{ type: 'IN', status: 'REJECTED', at: now, lat: branch.lat, lng: branch.lng }],
    });
    expect(res.status).toBe('OK');
  });

  it('acepta checada dentro del radio con buena precisión GPS', () => {
    const res = evaluatePunchGeofence({
      branch,
      lat: 19.4329,
      lng: -99.1332,
      accuracy: 15,
      type: 'IN',
      now,
      recentPunches: [],
    });
    expect(res.status).toBe('OK');
    expect(res.reason).toBeNull();
    expect(res.distanceM).toBeLessThan(50);
  });

  it('rechaza si accuracy supera maxAccuracyMeters', () => {
    const res = evaluatePunchGeofence({
      branch,
      lat: 19.432608,
      lng: -99.133209,
      accuracy: 150,
      type: 'IN',
      now,
      recentPunches: [],
    });
    expect(res.status).toBe('REJECTED');
    expect(res.reason).toBe('LOW_GPS_ACCURACY');
  });

  it('rechaza si el empleado está fuera de la geocerca', () => {
    const res = evaluatePunchGeofence({
      branch,
      lat: 19.44, // ~820 m al norte
      lng: -99.133209,
      accuracy: 12,
      type: 'IN',
      now,
      recentPunches: [],
    });
    expect(res.status).toBe('REJECTED');
    expect(res.reason).toBe('OUTSIDE_GEOFENCE');
  });

  it('rechaza checada duplicada del mismo tipo en menos de 2 minutos', () => {
    const res = evaluatePunchGeofence({
      branch,
      lat: 19.432608,
      lng: -99.133209,
      accuracy: 10,
      type: 'IN',
      now,
      recentPunches: [
        {
          type: 'IN',
          status: 'OK',
          at: new Date('2026-12-12T14:59:10.000Z'),
          lat: 19.432608,
          lng: -99.133209,
        },
      ],
    });
    expect(res.status).toBe('REJECTED');
    expect(res.reason).toBe('DUPLICATE_PUNCH');
  });

  it('rechaza salto imposible (50 km en 5 minutos)', () => {
    const res = evaluatePunchGeofence({
      branch,
      lat: 19.432608,
      lng: -99.133209,
      accuracy: 10,
      type: 'OUT',
      now,
      recentPunches: [
        {
          type: 'IN',
          status: 'OK',
          at: new Date('2026-12-12T14:55:00.000Z'),
          lat: 19.0, // ~48 km al sur hace 5 min
          lng: -99.133209,
        },
      ],
    });
    expect(res.status).toBe('REJECTED');
    expect(res.reason).toBe('IMPOSSIBLE_JUMP');
  });
});
