import { describe, expect, it } from 'vitest';
import type { AccessKey } from '@relochecador/shared';
import { linkStatus } from './CheckLinks.js';

const base: AccessKey = { id: '00000000-0000-4000-8000-000000000001', kind: 'EMPLOYEE', label: 'Ana', employeeId: '00000000-0000-4000-8000-000000000002', branchId: null, linked: false, linkedAt: null, expiresAt: null, createdAt: '2026-12-15T10:00:00Z' };
const now = Date.parse('2026-12-16T10:00:00Z');

describe('estado del enlace de checada', () => {
  it('sin enlace', () => expect(linkStatus(undefined, now)).toEqual({ label: 'Sin enlace', tone: 'idle' }));
  it('teléfono guardado', () => expect(linkStatus({ ...base, linked: true, linkedAt: '2026-12-15T12:00:00Z' }, now)).toMatchObject({ tone: 'ok', label: expect.stringContaining('Teléfono guardado') }));
  it('enviado y vigente avisa cuándo vence', () => expect(linkStatus({ ...base, expiresAt: '2026-12-17T10:00:00Z' }, now)).toMatchObject({ tone: 'warn', label: expect.stringMatching(/sin usar.*Vence/) }));
  it('vencido', () => expect(linkStatus({ ...base, expiresAt: '2026-12-16T09:00:00Z' }, now)).toEqual({ label: 'Venció sin usarse', tone: 'warn' }));
});
