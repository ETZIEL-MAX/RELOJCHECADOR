import { describe, expect, it } from 'vitest';
import {
  AcceptPrivacyConsentSchema,
  CreateBranchSchema,
  CreateClientSiteSchema,
  CreateDeviceSchema,
  CreateEmployeeSchema,
  CreatePunchRequestSchema,
  CreateScheduleSchema,
  OptionalModulesSchema,
  PayrollRuleSetInputSchema,
  suggestNextPunchType,
  UpdateCompanyProfileSchema,
} from './index.js';

describe('CreateBranchSchema', () => {
  it('valida coordenadas de sucursal y aplica radios por defecto', () => {
    const b = CreateBranchSchema.parse({ name: ' Norte ', lat: 25.686614, lng: -100.316113 });
    expect(b.name).toBe('Norte');
    expect(b.radiusMeters).toBe(100);
    expect(b.maxAccuracyMeters).toBe(100);
  });

  it('rechaza latitudes o longitudes fuera de rango', () => {
    expect(CreateBranchSchema.safeParse({ name: 'X', lat: 95, lng: 0 }).success).toBe(false);
    expect(CreateBranchSchema.safeParse({ name: 'X', lat: 0, lng: -190 }).success).toBe(false);
  });
});

describe('CreateEmployeeSchema', () => {
  it('acepta empleado válido con salario diario positivo', () => {
    const e = CreateEmployeeSchema.parse({
      number: ' 0010 ',
      name: ' Carlos Ruiz ',
      dailySalary: 500.5,
      branchId: 'b1',
    });
    expect(e.number).toBe('0010');
    expect(e.name).toBe('Carlos Ruiz');
  });

  it('rechaza salario diario cero o negativo', () => {
    expect(
      CreateEmployeeSchema.safeParse({ number: '1', name: 'A', dailySalary: 0, branchId: 'b1' }).success,
    ).toBe(false);
  });
});

describe('CreateScheduleSchema', () => {
  it('exige los 7 días de la semana y formato HH:mm', () => {
    const days = [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
      weekday === 0
        ? { weekday, inTime: null, outTime: null, breakMin: 0, isRestDay: true }
        : { weekday, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false },
    );
    expect(CreateScheduleSchema.safeParse({ name: 'General', days }).success).toBe(true);
    expect(CreateScheduleSchema.safeParse({ name: 'Corto', days: days.slice(0, 5) }).success).toBe(false);
    expect(
      CreateScheduleSchema.safeParse({
        name: 'MalHora',
        days: days.map((d, i) => (i === 1 ? { ...d, inTime: '9:00' } : d)),
      }).success,
    ).toBe(false);
  });
});

describe('CreatePunchRequestSchema', () => {
  it('valida tipo de checada, GPS y precisión', () => {
    const p = CreatePunchRequestSchema.parse({
      type: 'IN',
      lat: 19.4326,
      lng: -99.1332,
      accuracy: 18.5,
      employeeNumber: ' 0001 ',
    });
    expect(p.employeeNumber).toBe('0001');
  });

  it('rechaza precisión negativa o tipo desconocido', () => {
    expect(CreatePunchRequestSchema.safeParse({ type: 'IN', lat: 0, lng: 0, accuracy: -1 }).success).toBe(false);
    expect(CreatePunchRequestSchema.safeParse({ type: 'LUNCH', lat: 0, lng: 0, accuracy: 10 }).success).toBe(false);
  });
});

describe('PayrollRuleSetInputSchema', () => {
  it('aplica los valores por defecto del plan (sección 7)', () => {
    const r = PayrollRuleSetInputSchema.parse({});
    expect(r).toMatchObject({
      toleranceMin: 10,
      lateFromMin: 11,
      severeLateMin: 30,
      latesPerAbsence: 3,
      absenceDeductsSeventhDay: true,
      missingPunchIsAbsence: false,
      earlyLeaveMode: 'PROPORTIONAL',
      requireBreakPunches: false,
      breakToleranceMin: 10,
      breakExceededMode: 'INCIDENT_ONLY',
      overtimeDoubleHours: 9,
      holidayMultiplier: 3,
    });
  });
});

describe('Fase 1 bis: dispositivos fijos/móviles, vendedores en campo y visitas', () => {
  it('permite dispositivo MOBILE sin sucursal y exige branchId en FIXED', () => {
    expect(CreateDeviceSchema.safeParse({ name: 'Tablet Ruta 1', locationMode: 'MOBILE' }).success).toBe(true);
    expect(CreateDeviceSchema.safeParse({ name: 'Tablet Entrada', locationMode: 'FIXED' }).success).toBe(false);
    expect(
      CreateDeviceSchema.parse({ name: 'Tablet Entrada', branchId: 'b1' }),
    ).toMatchObject({ locationMode: 'FIXED', branchId: 'b1' });
  });

  it('soporta workMode y allowedBranchIds en empleados', () => {
    const fixed = CreateEmployeeSchema.parse({
      number: '0011',
      name: 'Ana',
      dailySalary: 400,
      branchId: 'b1',
    });
    expect(fixed.workMode).toBe('FIXED_BRANCH');
    expect(fixed.allowedBranchIds).toEqual([]);

    const sales = CreateEmployeeSchema.parse({
      number: '0012',
      name: 'Luis Ventas',
      dailySalary: 450,
      branchId: 'b1',
      workMode: 'FIELD_SALES',
    });
    expect(sales.workMode).toBe('FIELD_SALES');
  });

  it('valida OptionalModulesSchema y CreateClientSiteSchema', () => {
    expect(OptionalModulesSchema.parse({})).toEqual({
      fieldVisits: false,
      offlineQueue: false,
      fakeGpsHeuristics: true,
      flexibleSchedules: false,
    });

    const site = CreateClientSiteSchema.parse({ name: 'Abarrotes Don Pepe', lat: 19.43, lng: -99.13 });
    expect(site.radiusMeters).toBe(150);
  });

  it('acepta VISIT_IN/VISIT_OUT con clientSiteId, nota y offlineCapturedAt', () => {
    const p = CreatePunchRequestSchema.parse({
      type: 'VISIT_IN',
      lat: 19.43,
      lng: -99.13,
      accuracy: 20,
      clientSiteId: 'site-1',
      note: 'Levantamiento de pedido',
      offlineCapturedAt: '2026-12-13T10:15:00.000Z',
    });
    expect(p.type).toBe('VISIT_IN');
    expect(p.note).toBe('Levantamiento de pedido');
  });
});

describe('UpdateCompanyProfileSchema (una empresa)', () => {
  it('normaliza RFC a mayúsculas, recorta espacios y valida inicio de semana', () => {
    const parsed = UpdateCompanyProfileSchema.parse({
      name: ' Comercializadora del Norte ',
      rfc: ' cno200115ab9 ',
      timezone: 'America/Monterrey',
      state: ' Nuevo León ',
      weekStartsOn: 1,
    });
    expect(parsed).toEqual({
      name: 'Comercializadora del Norte',
      rfc: 'CNO200115AB9',
      timezone: 'America/Monterrey',
      state: 'Nuevo León',
      weekStartsOn: 1,
    });
    expect(UpdateCompanyProfileSchema.parse({ rfc: null }).rfc).toBeNull();
  });

  it('rechaza RFC mal formado o día de semana fuera de 0..6', () => {
    expect(UpdateCompanyProfileSchema.safeParse({ rfc: 'ABC123' }).success).toBe(false);
    expect(UpdateCompanyProfileSchema.safeParse({ weekStartsOn: 7 }).success).toBe(false);
  });
});

describe('suggestNextPunchType y AcceptPrivacyConsentSchema', () => {
  it('sugiere el siguiente movimiento lógico ignorando checadas rechazadas', () => {
    expect(suggestNextPunchType([])).toBe('IN');
    expect(suggestNextPunchType([{ type: 'IN', status: 'REJECTED' }])).toBe('IN');
    expect(suggestNextPunchType([{ type: 'IN', status: 'OK' }])).toBe('OUT');
    expect(suggestNextPunchType([{ type: 'IN', status: 'OK' }, { type: 'BREAK_OUT', status: 'REVIEW' }])).toBe('BREAK_IN');
    expect(suggestNextPunchType([{ type: 'VISIT_IN', status: 'OK' }])).toBe('VISIT_OUT');
    expect(suggestNextPunchType([{ type: 'OUT', status: 'OK' }])).toBe('IN');
  });

  it('valida consentimiento expreso LFPDPPP: solo confirma que leyó el aviso, sin versión', () => {
    const c = AcceptPrivacyConsentSchema.parse({ purposes: ['GEOLOCATION', 'BIOMETRY'] });
    expect(c).toEqual({ purposes: ['GEOLOCATION', 'BIOMETRY'] });
    expect(AcceptPrivacyConsentSchema.safeParse({ purposes: [] }).success).toBe(false);
  });
});
