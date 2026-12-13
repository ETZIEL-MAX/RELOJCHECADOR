import { describe, expect, it } from 'vitest';
import {
  LoginRequestSchema,
  RoleSchema,
  PayFrequencySchema,
  hasRole,
  DomainEventSchema,
  DOMAIN_EVENT_TYPES,
} from './index.js';

describe('RoleSchema', () => {
  it('acepta los cuatro roles del plan', () => {
    for (const r of ['ADMIN', 'HR', 'SUPERVISOR', 'EMPLOYEE']) {
      expect(RoleSchema.parse(r)).toBe(r);
    }
  });
  it('rechaza roles desconocidos', () => {
    expect(RoleSchema.safeParse('ROOT').success).toBe(false);
  });
});

describe('hasRole', () => {
  it('ADMIN cumple cualquier rol requerido', () => {
    expect(hasRole('ADMIN', ['HR'])).toBe(true);
    expect(hasRole('ADMIN', ['EMPLOYEE'])).toBe(true);
  });
  it('un rol cumple si está en la lista', () => {
    expect(hasRole('HR', ['HR', 'SUPERVISOR'])).toBe(true);
  });
  it('un rol no cumple si no está en la lista', () => {
    expect(hasRole('EMPLOYEE', ['HR'])).toBe(false);
    expect(hasRole('SUPERVISOR', ['HR'])).toBe(false);
  });
});

describe('PayFrequencySchema', () => {
  it('solo semanal o quincenal', () => {
    expect(PayFrequencySchema.parse('WEEKLY')).toBe('WEEKLY');
    expect(PayFrequencySchema.parse('BIWEEKLY')).toBe('BIWEEKLY');
    expect(PayFrequencySchema.safeParse('MONTHLY').success).toBe(false);
  });
});

describe('LoginRequestSchema', () => {
  it('normaliza el correo a minúsculas y sin espacios', () => {
    const r = LoginRequestSchema.parse({ email: '  RH@Empresa.MX ', password: 'secreto123' });
    expect(r.email).toBe('rh@empresa.mx');
  });
  it('rechaza correo inválido y contraseña vacía', () => {
    expect(LoginRequestSchema.safeParse({ email: 'no-es-correo', password: 'x' }).success).toBe(false);
    expect(LoginRequestSchema.safeParse({ email: 'a@b.mx', password: '' }).success).toBe(false);
  });
});

describe('DomainEventSchema', () => {
  it('incluye los eventos de dominio del plan', () => {
    expect(DOMAIN_EVENT_TYPES).toEqual(
      expect.arrayContaining([
        'employee.created',
        'schedule.changed',
        'face.enrolled',
        'punch.recorded',
        'punch.rejected',
        'incident.created',
        'payroll.closed',
        'report.ready',
      ]),
    );
  });
  it('valida un sobre de evento', () => {
    const ev = DomainEventSchema.parse({
      id: '7d9f4f8e-2a3b-4c5d-8e9f-0a1b2c3d4e5f',
      type: 'employee.created',
      companyId: 'c1',
      occurredAt: '2026-12-12T23:00:00.000Z',
      payload: { employeeId: 'e1' },
    });
    expect(ev.type).toBe('employee.created');
  });
  it('rechaza tipos de evento desconocidos', () => {
    expect(
      DomainEventSchema.safeParse({
        id: '7d9f4f8e-2a3b-4c5d-8e9f-0a1b2c3d4e5f',
        type: 'algo.raro',
        companyId: 'c1',
        occurredAt: '2026-12-12T23:00:00.000Z',
        payload: {},
      }).success,
    ).toBe(false);
  });
});
