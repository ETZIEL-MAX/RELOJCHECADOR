import { describe, expect, it } from 'vitest';
import { DEFAULT_PAYROLL_RULES } from '@relochecador/payroll-rules';
import type { PayrollPeriodSnapshot } from '@relochecador/shared';
import { buildContpaqiSnapshotDraft, type ContpaqiDraftSettings } from './contpaqi-snapshot-draft.js';

const snapshot: PayrollPeriodSnapshot = {
  companyName: 'Empresa de prueba', outputMode: 'CONTPAQI',
  preview: { start: '2026-01-12', end: '2026-01-18', dates: ['2026-01-16'],
    rules: { ...DEFAULT_PAYROLL_RULES, id: 'reglas', companyId: 'empresa', version: 1, validFrom: '2026-01-01' },
    lines: [{ employeeId: 'persona-ficticia', employeeNumber: '0001', employeeName: 'Ejemplo', dailySalary: 500,
      frequency: 'WEEKLY', totalDays: 7, paidDays: 6, absences: 1, lates: 0, absencesFromLates: 0, effectiveAbsences: 1,
      seventhDayDeductionDays: 0, absenceDeduction: 500, earlyLeaveMinutes: 0, earlyLeaveDeduction: 0,
      breakExceededMinutes: 0, breakDeduction: 0, overtimeDoubleHours: 2, overtimeTripleHours: 0, overtimePay: 250,
      holidayWorkedDays: 0, holidayExtraPay: 0, basePay: 3500, netVariablePay: 3250, dayCodes: {} }],
  },
  incidents: [{ id: 'falta-ficticia', companyId: 'empresa', employeeId: 'persona-ficticia', date: '2026-01-16',
    kind: 'ABSENCE', minutes: 0, justified: false, justificationNote: null, approvedBy: null, reviewedAt: '2026-01-19T00:00:00.000Z' }],
};
const settings: ContpaqiDraftSettings = {
  employeePrefix: 'E', movementPrefix: 'M', year: '2026', periodType: 'Semanal', periodNumber: '2',
  dateFormat: 'DD/MM/YYYY', decimalSeparator: '.', decimals: 2,
  concepts: { ABSENCE: { description: 'Falta injustificada', value: 'quantity' }, OVERTIME_DOUBLE: { description: 'Horas extras', value: 'quantity' } },
};

describe('borrador CONTPAQi desde nómina ficticia', () => {
  it('convierte faltas y horas extra sin modificar el cierre', () => {
    const before = JSON.stringify(snapshot);
    const [employee, absence, overtime] = buildContpaqiSnapshotDraft(snapshot, settings).toString('ascii').split('\r\n');
    expect(employee!.slice(6, 15).trim()).toBe('0001');
    expect(absence!.slice(2, 35).trim()).toBe('Falta injustificada');
    expect(absence!.slice(36, 48).trim()).toBe('1.00');
    expect(absence!.slice(49, 64).trim()).toBe('16/01/2026');
    expect(overtime!.slice(2, 35).trim()).toBe('Horas extras');
    expect(overtime!.slice(36, 48).trim()).toBe('2.00');
    expect(JSON.stringify(snapshot)).toBe(before);
  });
  it('no inventa conceptos ni exporta incidencias sin revisar', () => {
    expect(() => buildContpaqiSnapshotDraft(snapshot, { ...settings, concepts: {} })).toThrow('Falta configurar');
    expect(() => buildContpaqiSnapshotDraft({ ...snapshot, incidents: [{ ...snapshot.incidents[0]!, reviewedAt: null }] }, settings)).toThrow('pendientes');
    expect(() => buildContpaqiSnapshotDraft({ ...snapshot, preview: { ...snapshot.preview,
      lines: [{ ...snapshot.preview.lines[0]!, breakDeduction: 10 }] } }, settings)).toThrow('comida');
    expect(() => buildContpaqiSnapshotDraft({ ...snapshot, preview: { ...snapshot.preview,
      lines: [...snapshot.preview.lines, { ...snapshot.preview.lines[0]!, employeeId: 'otro' }] } }, settings)).toThrow('única');
  });
});
