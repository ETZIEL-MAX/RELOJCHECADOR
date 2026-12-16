import { describe, expect, it } from 'vitest';
import { employeeReportDays, expectedMinutes } from './hours-report.js';

const work = { inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false };
const rest = { inTime: null, outTime: null, breakMin: 0, isRestDay: true };

describe('reporte de horas por empleado', () => {
  it('calcula lo que debía trabajar según el horario', () => {
    expect(expectedMinutes(work, false)).toBe(480);
    expect(expectedMinutes(rest, false)).toBe(0);
    expect(expectedMinutes(work, true)).toBe(0);
    expect(expectedMinutes(undefined, false)).toBe(0);
  });

  it('suma lo trabajado, lo que falta, y no cuenta como faltante un día que aún no llega', () => {
    const days = employeeReportDays({
      dates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-13'], from: '2026-12-07', today: '2026-12-09',
      scheduleByWeekday: { 1: work, 2: work, 3: work, 0: rest }, holidays: new Set(),
      codes: { '2026-12-07': 'A', '2026-12-08': 'F' },
      punches: [
        { type: 'IN', date: '2026-12-07', localTime: '09:00' }, { type: 'BREAK_OUT', date: '2026-12-07', localTime: '14:00' },
        { type: 'BREAK_IN', date: '2026-12-07', localTime: '15:00' }, { type: 'OUT', date: '2026-12-07', localTime: '17:00' },
      ],
    });
    expect(days.map((day) => [day.date, day.expectedMinutes, day.workedMinutes, day.missingMinutes])).toEqual([
      ['2026-12-07', 480, 420, 60],   // salió una hora antes de tiempo
      ['2026-12-08', 480, 0, 480],    // no vino
      ['2026-12-09', 480, 0, 480],    // hoy: todavía puede checar, pero lo que no lleva se muestra
      ['2026-12-13', 0, 0, 0],        // descanso
    ]);
    expect(days[0]).toMatchObject({ in: '09:00', out: '17:00', breakMinutes: 60, code: 'A' });
  });

  it('no cuenta faltantes del futuro ni antes de la fecha de ingreso', () => {
    const days = employeeReportDays({
      dates: ['2026-12-07', '2026-12-08', '2026-12-09'], from: '2026-12-08', today: '2026-12-08',
      scheduleByWeekday: { 1: work, 2: work, 3: work }, holidays: new Set(), codes: {}, punches: [],
    });
    expect(days.map((day) => [day.date, day.missingMinutes])).toEqual([['2026-12-08', 480], ['2026-12-09', 0]]);
  });
});
