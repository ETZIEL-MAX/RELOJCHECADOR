/** Estado de cada día de un empleado para el tablero, con las mismas reglas de retardo y falta que la nómina. */
import type { AttendanceDayDto, PunchStatus, PunchType } from '@relochecador/shared';
import { evaluateDayAttendance, type DayScheduleInput, type PayrollRulesConfig } from '@relochecador/payroll-rules';

export function employeeDays(input: {
  dates: string[];
  today: string;
  hiredAt: string | null;
  schedule: Record<number, DayScheduleInput> | undefined;
  holidays: Set<string>;
  punches: Array<{ date: string; localTime: string; type: PunchType; status: PunchStatus }>;
  rules: PayrollRulesConfig;
  /** Claves `fecha:TIPO` de incidencias justificadas. */
  justified: Set<string>;
}): AttendanceDayDto[] {
  return input.dates.map((date) => {
    const punches = input.punches.filter((punch) => punch.date === date && punch.status !== 'REJECTED');
    const ins = punches.filter((punch) => punch.type === 'IN').map((punch) => punch.localTime).sort();
    const outs = punches.filter((punch) => punch.type === 'OUT').map((punch) => punch.localTime).sort();
    const firstIn = ins[0] ?? null;
    const lastOut = outs.at(-1) ?? null;
    const base = { date, firstIn, lastOut, lateMin: 0, review: punches.some((punch) => punch.status === 'REVIEW') };
    if (input.hiredAt && date < input.hiredAt) return { ...base, status: 'NOT_HIRED' as const };
    if (date > input.today) return { ...base, status: 'UPCOMING' as const };

    const holiday = input.holidays.has(date);
    const day = input.schedule?.[new Date(`${date}T12:00:00Z`).getUTCDay()];
    const working = !holiday && day && !day.isRestDay && day.inTime && day.outTime ? day : null;
    if (!punches.length) {
      if (input.justified.has(`${date}:ABSENCE`)) return { ...base, status: 'JUSTIFIED' as const };
      if (holiday) return { ...base, status: 'HOLIDAY' as const };
      if (!day) return { ...base, status: 'NOT_CHECKED' as const };
      if (!working) return { ...base, status: 'REST' as const };
      return { ...base, status: date === input.today ? 'NOT_CHECKED' as const : 'ABSENT' as const };
    }

    let status: AttendanceDayDto['status'] = 'ON_TIME';
    if (working && firstIn) {
      // Para juzgar la llegada se completa una salida: el retardo no depende de que ya se haya ido.
      const out = lastOut && lastOut > working.outTime! ? lastOut : working.outTime!;
      const { incidents } = evaluateDayAttendance({
        date, schedule: working, isHoliday: false, rules: input.rules,
        punches: [{ date, localTime: firstIn, type: 'IN' }, { date, localTime: out, type: 'OUT' }],
      });
      const late = incidents.find((item) => item.kind === 'LATE' || item.kind === 'ABSENCE');
      if (late) {
        base.lateMin = late.minutes;
        status = input.justified.has(`${date}:${late.kind}`) ? 'JUSTIFIED' : late.kind === 'LATE' ? 'LATE' : 'ABSENT';
      }
    }
    if (status === 'ON_TIME' && date < input.today && (!firstIn || !lastOut)) status = 'INCOMPLETE';
    return { ...base, status };
  });
}
