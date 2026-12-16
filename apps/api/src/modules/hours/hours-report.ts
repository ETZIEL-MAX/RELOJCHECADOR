import { dailyHours, type HoursPunch } from './daily-hours.js';

export interface ScheduleDayInfo { inTime: string | null; outTime: string | null; breakMin: number; isRestDay: boolean }
export interface ReportDay {
  date: string; code: string | null; expectedMinutes: number;
  in: string | null; out: string | null; breakMinutes: number; workedMinutes: number; missingMinutes: number;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Minutos que debía trabajar ese día según su horario: 0 si descansa o es festivo. */
export function expectedMinutes(day: ScheduleDayInfo | undefined, holiday: boolean): number {
  if (!day || day.isRestDay || holiday || !day.inTime || !day.outTime) return 0;
  return Math.max(0, minutes(day.outTime) - minutes(day.inTime) - day.breakMin);
}

/**
 * Horas por día de un empleado: lo que debía, lo que trabajó y lo que le falta.
 * Los días que aún no llegan (después de `today`) no cuentan como faltantes.
 */
export function employeeReportDays(input: {
  dates: readonly string[]; from: string; today: string;
  scheduleByWeekday: Record<number, ScheduleDayInfo | undefined>; holidays: ReadonlySet<string>;
  punches: readonly HoursPunch[]; codes: Record<string, string | undefined>;
}): ReportDay[] {
  const worked = new Map(dailyHours(input.punches).map((day) => [day.date, day]));
  return input.dates.filter((date) => date >= input.from).map((date) => {
    const expected = expectedMinutes(input.scheduleByWeekday[weekday(date)], input.holidays.has(date));
    const day = worked.get(date);
    const workedMinutes = day?.workedMinutes ?? 0;
    return {
      date, code: input.codes[date] ?? null, expectedMinutes: expected, in: day?.in ?? null, out: day?.out ?? null,
      breakMinutes: day?.breakMinutes ?? 0, workedMinutes,
      missingMinutes: date > input.today ? 0 : Math.max(0, expected - workedMinutes),
    };
  });
}
