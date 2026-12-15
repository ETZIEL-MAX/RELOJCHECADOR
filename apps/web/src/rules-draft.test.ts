import { describe, expect, it } from 'vitest';
import { draftRulesText } from './rules-draft.js';

const base = {
  toleranceMin: 10, lateFromMin: 11, severeLateMin: 30, latesPerAbsence: 3, absenceDeductsSeventhDay: true, missingPunchIsAbsence: false,
  earlyLeaveMode: 'PROPORTIONAL', requireBreakPunches: false, breakToleranceMin: 10, breakExceededMode: 'INCIDENT_ONLY',
  overtimeDoubleHours: 9, holidayMultiplier: 3,
} as const;

describe('borrador del reglamento', () => {
  it('usa los números que RH configuró y nombra la empresa', () => {
    const text = draftRulesText('Taller Pérez', { ...base, toleranceMin: 15, latesPerAbsence: 4, severeLateMin: 45 });
    expect(text).toContain('Taller Pérez');
    expect(text).toContain('15 minutos');
    expect(text).toContain('4 retardos');
    expect(text).toContain('45 minutos');
  });

  it('avisa desde la primera línea que es un borrador que necesita revisión legal', () => {
    const [first, second] = draftRulesText('X', base).split('\n').filter(Boolean);
    expect(`${first} ${second}`).toMatch(/BORRADOR/);
    expect(draftRulesText('X', base)).toMatch(/abogado/);
  });

  it('cambia lo que dice según las reglas de comida, salida anticipada y séptimo día', () => {
    const strict = draftRulesText('X', { ...base, requireBreakPunches: true, earlyLeaveMode: 'NONE', absenceDeductsSeventhDay: false });
    expect(strict).toMatch(/debe checar la salida y el regreso de la comida/i);
    expect(strict).toMatch(/no genera descuento/i);
    expect(strict).not.toMatch(/séptimo día/i);
    const loose = draftRulesText('X', { ...base, requireBreakPunches: false, earlyLeaveMode: 'PROPORTIONAL', absenceDeductsSeventhDay: true });
    expect(loose).toMatch(/séptimo día/i);
    expect(loose).toMatch(/proporcional/i);
  });

  it('no inventa cifras de ley: no cita artículos ni porcentajes que RH no configuró', () => {
    expect(draftRulesText('X', base)).not.toMatch(/art[ií]culo \d|%/i);
  });
});
