import type { AttendanceDayDto, AttendanceStatus } from '@relochecador/shared';

export const statusText: Record<AttendanceStatus, string> = {
  ON_TIME: 'A tiempo', LATE: 'Retardo', ABSENT: 'Falta', INCOMPLETE: 'Falta una checada', NOT_CHECKED: 'Sin checar',
  JUSTIFIED: 'Justificado', REST: 'Descanso', HOLIDAY: 'Festivo', UPCOMING: 'Por venir', NOT_HIRED: 'Aún no ingresaba',
};
export const statusTone: Record<AttendanceStatus, 'ok' | 'warn' | 'bad' | 'idle'> = {
  ON_TIME: 'ok', LATE: 'warn', ABSENT: 'bad', INCOMPLETE: 'warn', NOT_CHECKED: 'idle', JUSTIFIED: 'ok',
  REST: 'idle', HOLIDAY: 'idle', UPCOMING: 'idle', NOT_HIRED: 'idle',
};
export const present = (day: AttendanceDayDto) => day.firstIn !== null || day.lastOut !== null;

export function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export type Span = 'week' | 'fortnight' | 'month';

/** Primer y último día de la semana, quincena o mes que contiene la fecha. */
export function spanRange(span: Span, date: string, weekStartsOn: number) {
  if (span === 'week') {
    const start = addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() - weekStartsOn + 7) % 7));
    return { start, end: addDays(start, 6) };
  }
  const month = date.slice(0, 7);
  const lastDay = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
  if (span === 'month') return { start: `${month}-01`, end: `${month}-${lastDay}` };
  return Number(date.slice(8)) <= 15
    ? { start: `${month}-01`, end: `${month}-15` }
    : { start: `${month}-16`, end: `${month}-${lastDay}` };
}

/** Un día dentro del periodo anterior o siguiente. */
export function shiftSpan(span: Span, date: string, weekStartsOn: number, step: -1 | 1) {
  const { start, end } = spanRange(span, date, weekStartsOn);
  return step === 1 ? addDays(end, 1) : addDays(start, -1);
}

export const longDate = (date: string) => new Intl.DateTimeFormat('es-MX', {
  timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long',
}).format(new Date(`${date}T12:00:00Z`));
