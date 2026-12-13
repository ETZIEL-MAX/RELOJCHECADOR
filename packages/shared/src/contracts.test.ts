import { describe, expect, it } from 'vitest';
import {
  CreateBranchSchema,
  CreateEmployeeSchema,
  CreatePunchRequestSchema,
  CreateScheduleSchema,
  PayrollRuleSetInputSchema,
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
      overtimeDoubleHours: 9,
      holidayMultiplier: 3,
    });
  });
});
