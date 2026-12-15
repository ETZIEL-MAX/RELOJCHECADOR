import { describe, expect, it } from 'vitest';
import { DEFAULT_PAYROLL_RULES } from '@relochecador/payroll-rules';
import { employeeDays } from './daily-status.js';

// 2026-12-07 es lunes.
const schedule = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((weekday) => [weekday, {
  weekday, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: weekday === 0 || weekday === 6,
}]));
const punch = (date: string, localTime: string, type: 'IN' | 'OUT' = 'IN', status: 'OK' | 'REVIEW' | 'REJECTED' = 'OK') =>
  ({ date, localTime, type, status });
function day(date: string, punches: ReturnType<typeof punch>[] = [], extra: Partial<Parameters<typeof employeeDays>[0]> = {}) {
  return employeeDays({
    dates: [date], today: '2026-12-10', hiredAt: null, schedule, holidays: new Set(), punches,
    rules: DEFAULT_PAYROLL_RULES, justified: new Set(), ...extra,
  })[0]!;
}

describe('employeeDays', () => {
  it('distingue a tiempo, retardo y falta por retardo grave con las reglas de nómina', () => {
    const out = punch('2026-12-07', '18:00', 'OUT');
    expect(day('2026-12-07', [punch('2026-12-07', '09:05'), out])).toMatchObject({ status: 'ON_TIME', firstIn: '09:05', lastOut: '18:00', lateMin: 0 });
    expect(day('2026-12-07', [punch('2026-12-07', '09:20'), out])).toMatchObject({ status: 'LATE', lateMin: 20 });
    expect(day('2026-12-07', [punch('2026-12-07', '09:45'), out])).toMatchObject({ status: 'ABSENT', lateMin: 45 });
  });

  it('solo marca falta en un día laboral ya terminado y con horario', () => {
    expect(day('2026-12-07').status).toBe('ABSENT');
    expect(day('2026-12-10').status).toBe('NOT_CHECKED');
    expect(day('2026-12-07', [], { schedule: undefined }).status).toBe('NOT_CHECKED');
    expect(day('2026-12-06').status).toBe('REST');
    expect(day('2026-12-07', [], { holidays: new Set(['2026-12-07']) }).status).toBe('HOLIDAY');
    expect(day('2026-12-11').status).toBe('UPCOMING');
    expect(day('2026-12-07', [], { hiredAt: '2026-12-08' }).status).toBe('NOT_HIRED');
  });

  it('respeta justificaciones', () => {
    expect(day('2026-12-07', [], { justified: new Set(['2026-12-07:ABSENCE']) }).status).toBe('JUSTIFIED');
    expect(day('2026-12-07', [punch('2026-12-07', '09:20'), punch('2026-12-07', '18:00', 'OUT')],
      { justified: new Set(['2026-12-07:LATE']) }).status).toBe('JUSTIFIED');
  });

  it('hoy con solo la entrada cuenta como presente; un día pasado sin salida queda incompleto', () => {
    expect(day('2026-12-10', [punch('2026-12-10', '08:58')]).status).toBe('ON_TIME');
    expect(day('2026-12-10', [punch('2026-12-10', '09:20')]).status).toBe('LATE');
    expect(day('2026-12-07', [punch('2026-12-07', '08:58')]).status).toBe('INCOMPLETE');
  });

  it('ignora rechazadas y avisa cuando hay checadas por revisar', () => {
    expect(day('2026-12-07', [punch('2026-12-07', '09:00', 'IN', 'REJECTED')])).toMatchObject({ status: 'ABSENT', firstIn: null, review: false });
    expect(day('2026-12-07', [punch('2026-12-07', '09:00', 'IN', 'REVIEW'), punch('2026-12-07', '18:00', 'OUT')]).review).toBe(true);
  });
});
