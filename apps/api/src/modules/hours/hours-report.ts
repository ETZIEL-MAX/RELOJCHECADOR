import ExcelJS from 'exceljs';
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

export interface HoursReportData {
  company: string; start: string; end: string;
  rows: { number: string; name: string; expectedMinutes: number; workedMinutes: number; missingMinutes: number; absences: number; lates: number;
    earlyLeaveMinutes: number; overtimeHours: number; days: ReportDay[] }[];
}

const hours = (minutes: number) => Math.round(minutes / 60 * 100) / 100;
const codeNames: Record<string, string> = { A: 'Asistió', F: 'Falta', R: 'Retardo', J: 'Justificada', D: 'Descanso', V: 'Festivo' };

/** Excel del reporte: una hoja de resumen por empleado y otra con el detalle de cada día. Las horas van en decimales para sumar. */
export async function buildHoursWorkbook(report: HoursReportData): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet('Resumen');
  summary.addRow([report.company]).font = { bold: true, size: 14 };
  summary.addRow([`Horas del ${report.start} al ${report.end}`]);
  summary.addRow([]);
  const head = summary.addRow(['Número', 'Empleado', 'Horas que debía', 'Horas trabajadas', 'Horas que le faltan', 'Faltas', 'Retardos', 'Min. salida antes', 'Horas extra']);
  head.font = { bold: true };
  for (const row of report.rows) {
    summary.addRow([row.number, row.name, hours(row.expectedMinutes), hours(row.workedMinutes), hours(row.missingMinutes), row.absences, row.lates, row.earlyLeaveMinutes, row.overtimeHours]);
  }
  const first = head.number + 1;
  const last = summary.rowCount;
  if (last >= first) {
    const total = summary.addRow(['', 'Total', ...['C', 'D', 'E', 'F', 'G', 'H', 'I'].map((column) => ({ formula: `SUM(${column}${first}:${column}${last})` }))]);
    total.font = { bold: true };
  }
  summary.columns.forEach((column, index) => { column.width = index === 1 ? 30 : 16; });
  const detail = book.addWorksheet('Detalle por día');
  detail.addRow(['Número', 'Empleado', 'Fecha', 'Entrada', 'Salida', 'Comida (min)', 'Horas que debía', 'Horas trabajadas', 'Horas que faltan', 'Nota']).font = { bold: true };
  for (const row of report.rows) {
    for (const day of row.days) {
      detail.addRow([row.number, row.name, day.date, day.in ?? '', day.out ?? '', day.breakMinutes, hours(day.expectedMinutes), hours(day.workedMinutes), hours(day.missingMinutes), day.code ? codeNames[day.code] ?? day.code : '']);
    }
  }
  detail.columns.forEach((column, index) => { column.width = index === 1 ? 30 : 14; });
  detail.views = [{ state: 'frozen', ySplit: 1 }];
  return Buffer.from(await book.xlsx.writeBuffer());
}
