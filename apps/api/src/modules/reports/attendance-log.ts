import PDFDocument from 'pdfkit';
import { leaveKindLabels, type LeaveKind } from '@relochecador/shared';
import type { PrismaClient } from '../../db.js';
import { dayMs, isoDay, localClock, punchTimes, toDate } from '../../period-range.js';
import { dailyHours } from '../hours/daily-hours.js';
import { expectedMinutes, type ScheduleDayInfo } from '../hours/hours-report.js';
import { verifyChain, type ChainReport } from '../attendance/seal.js';

export const SYSTEM_NAME = 'RELOchecador';

export interface LogDay {
  date: string; entry: string | null; exit: string | null; breakMinutes: number;
  ordinaryMinutes: number; overtimeMinutes: number; incidents: string[]; methods: string[]; corrected: boolean;
}
export interface LogEmployee {
  number: string; name: string; curp: string | null; nss: string | null; jobTitle: string | null; active: boolean;
  days: LogDay[]; totals: { ordinaryMinutes: number; overtimeMinutes: number; absences: number; onSiteDays: number; teleworkDays: number };
}
export interface AttendanceLog {
  system: string; generatedAt: string; start: string; end: string;
  company: { legalName: string; name: string; rfc: string | null; employerRegistration: string | null; timezone: string };
  integrity: ChainReport;
  employees: LogEmployee[];
}

const incidentNames: Record<string, string> = {
  LATE: 'Retardo', ABSENCE: 'Falta', EARLY_LEAVE: 'Salida anticipada', MISSING_PUNCH: 'Checada omitida',
  BREAK_EXCEEDED: 'Exceso de comida', MISSING_BREAK_PUNCH: 'Comida sin checar', OVERTIME: 'Tiempo extra',
};
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Bitácora de asistencia: lo que la norma pide guardar y poder entregar a la autoridad. Solo lee; no modifica nada. */
export async function buildAttendanceLog(db: PrismaClient, companyId: string, range: { start: string; end: string }): Promise<AttendanceLog> {
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  const dates = Array.from({ length: (toDate(range.end).getTime() - toDate(range.start).getTime()) / dayMs + 1 },
    (_, index) => isoDay(new Date(toDate(range.start).getTime() + index * dayMs)));
  const [employees, schedules, holidays, punches, incidents, leaves, integrity] = await Promise.all([
    db.employee.findMany({ where: { companyId }, orderBy: { number: 'asc' } }),
    db.schedule.findMany({ where: { companyId }, include: { days: true } }),
    db.holiday.findMany({ where: { companyId, date: { gte: toDate(range.start), lte: toDate(range.end) } } }),
    db.punch.findMany({ where: { companyId, status: { in: ['OK', 'REVIEW'] }, ...punchTimes(range) } }),
    db.incident.findMany({ where: { companyId, date: { gte: toDate(range.start), lte: toDate(range.end) } } }),
    db.leaveRecord.findMany({ where: { companyId, status: 'APPROVED', start: { lte: range.end }, end: { gte: range.start } } }),
    verifyChain(db),
  ]);
  const local = localClock(company.timezone);
  const today = local(new Date()).date;
  const holidayDates = new Set(holidays.map(({ date }) => isoDay(date)));
  const scheduleDays = new Map(schedules.map(({ id, days }) => [id, Object.fromEntries(days.map((day) => [day.weekday, day as ScheduleDayInfo]))]));
  const result: LogEmployee[] = [];
  for (const employee of employees) {
    const own = punches.map((punch) => ({ punch, ...local(punch.offlineCapturedAt ?? punch.at) }))
      .filter(({ punch, date }) => punch.employeeId === employee.id && date >= range.start && date <= range.end);
    if (!employee.active && !own.length) continue;
    const worked = new Map(dailyHours(own.map(({ punch, date, localTime }) => ({ type: punch.type, date, localTime }))).map((day) => [day.date, day]));
    const schedule = employee.scheduleId ? scheduleDays.get(employee.scheduleId) : undefined;
    const days: LogDay[] = dates.map((date) => {
      const day = worked.get(date);
      const expected = expectedMinutes(schedule?.[weekday(date)], holidayDates.has(date));
      const workedMinutes = day?.workedMinutes ?? 0;
      const covered = leaves.filter((leave) => leave.employeeId === employee.id && leave.start <= date && leave.end >= date);
      const excused = covered.filter((leave) => leave.kind !== 'TELEWORK');
      const names = [
        ...covered.map((leave) => leaveKindLabels[leave.kind as LeaveKind]),
        ...incidents.filter((row) => row.employeeId === employee.id && isoDay(row.date) === date)
          .map((row) => `${incidentNames[row.kind] ?? row.kind}${row.minutes ? ` (${row.minutes} min)` : ''}${row.justified ? ' justificada' : ''}`),
      ];
      const dayPunches = own.filter((item) => item.date === date);
      if (!dayPunches.length && expected > 0 && date < today && !excused.length && !names.some((name) => name.startsWith('Falta'))) names.push('Sin checadas');
      return {
        date, entry: day?.in ?? null, exit: day?.out ?? null, breakMinutes: day?.breakMinutes ?? 0,
        ordinaryMinutes: expected > 0 ? Math.min(workedMinutes, expected) : 0,
        overtimeMinutes: Math.max(0, workedMinutes - expected), incidents: names,
        methods: [...new Set(dayPunches.map((item) => item.punch.method))],
        corrected: dayPunches.some((item) => item.punch.method === 'CORRECTION'),
      };
    });
    result.push({
      number: employee.number, name: employee.name, curp: employee.curp, nss: employee.nss, jobTitle: employee.jobTitle, active: employee.active, days,
      totals: {
        ordinaryMinutes: days.reduce((sum, day) => sum + day.ordinaryMinutes, 0),
        overtimeMinutes: days.reduce((sum, day) => sum + day.overtimeMinutes, 0),
        onSiteDays: days.filter((day) => day.entry && !day.incidents.includes('Teletrabajo')).length,
        teleworkDays: days.filter((day) => day.incidents.includes('Teletrabajo')).length,
        absences: days.filter((day) => day.incidents.includes('Sin checadas') || day.incidents.some((name) => name.startsWith('Falta') && !name.endsWith('justificada'))).length,
      },
    });
  }
  return {
    system: SYSTEM_NAME, generatedAt: new Date().toISOString(), start: range.start, end: range.end,
    company: { legalName: company.legalName ?? company.name, name: company.name, rfc: company.rfc, employerRegistration: company.employerRegistration, timezone: company.timezone },
    integrity, employees: result,
  };
}

const hours = (minutes: number) => (Math.round(minutes / 60 * 100) / 100).toFixed(2);
const methodNames: Record<string, string> = { FACE: 'Rostro', PIN: 'PIN', GPS: 'GPS', CORRECTION: 'Corrección RH' };

const cell = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;

/** CSV con una fila por empleado y día, y la identificación de la empresa en cada fila. Con BOM para que Excel respete los acentos. */
export function attendanceLogCsv(log: AttendanceLog): string {
  const head = ['Razón social', 'RFC', 'Registro patronal', 'Número', 'Nombre', 'CURP', 'Puesto', 'Fecha', 'Entrada', 'Salida', 'Descanso (min)',
    'Horas ordinarias', 'Horas extra', 'Incidencias', 'Cómo se identificó', 'Corregida'];
  const lines = [head.map(cell).join(',')];
  for (const employee of log.employees) {
    for (const day of employee.days) {
      lines.push([
        log.company.legalName, log.company.rfc, log.company.employerRegistration, employee.number, employee.name, employee.curp, employee.jobTitle,
        day.date, day.entry, day.exit, day.breakMinutes, hours(day.ordinaryMinutes), hours(day.overtimeMinutes), day.incidents.join('; '),
        day.methods.map((method) => methodNames[method] ?? method).join('; '), day.corrected ? 'Sí' : 'No',
      ].map(cell).join(','));
    }
  }
  lines.push(cell(`Generado por ${log.system} el ${log.generatedAt}. Integridad de las checadas: ${log.integrity.ok ? 'correcta' : 'ALTERADA'} (${log.integrity.total} checadas).`));
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** PDF listo para entregar: encabezado con empresa y sistema, una sección por trabajador y el estado de integridad al final. */
export async function attendanceLogPdf(log: AttendanceLog): Promise<Buffer> {
  const margin = 40;
  const doc = new PDFDocument({
    size: 'LETTER', layout: 'landscape', margin, bufferPages: true,
    info: { Title: 'Bitácora de asistencia', Author: log.company.legalName, Subject: `Generado por ${log.system}` },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const columns = [{ t: 'Fecha', w: 62 }, { t: 'Entrada', w: 46 }, { t: 'Salida', w: 46 }, { t: 'Descanso', w: 52 }, { t: 'H. ordin.', w: 50 }, { t: 'H. extra', w: 46 }, { t: 'Incidencias', w: 260 }, { t: 'Identificación', w: 120 }];
  const bottom = doc.page.height - 56;
  const header = () => {
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#182b2c').text('Bitácora de asistencia', margin, margin);
    doc.font('Helvetica').fontSize(9).fillColor('#496263')
      .text(`${log.company.legalName}   |   RFC: ${log.company.rfc ?? 'no registrado'}   |   Registro patronal: ${log.company.employerRegistration ?? 'no registrado'}`)
      .text(`Periodo: ${log.start} a ${log.end}   |   Zona horaria: ${log.company.timezone}   |   Sistema: ${log.system}   |   Generado: ${log.generatedAt}`);
    doc.moveDown(.5);
  };
  const row = (values: string[], bold = false) => {
    let x = margin;
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#182b2c');
    columns.forEach((column, index) => { doc.text(values[index] ?? '', x, y, { width: column.w - 4, height: 11, ellipsis: true, lineBreak: false }); x += column.w; });
    doc.y = y + 11;
  };
  header();
  for (const employee of log.employees) {
    if (doc.y + 70 > bottom) { doc.addPage(); header(); }
    doc.moveDown(.4);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0b6559')
      .text(`${employee.number} · ${employee.name}   CURP: ${employee.curp ?? '—'}   NSS: ${employee.nss ?? '—'}   Puesto: ${employee.jobTitle ?? '—'}${employee.active ? '' : '   (baja)'}`, margin, doc.y);
    row(columns.map((column) => column.t), true);
    for (const day of employee.days) {
      if (doc.y + 14 > bottom) { doc.addPage(); header(); row(columns.map((column) => column.t), true); }
      row([day.date, day.entry ?? '', day.exit ?? '', day.breakMinutes ? `${day.breakMinutes} min` : '', hours(day.ordinaryMinutes), hours(day.overtimeMinutes),
        day.incidents.join('; '), `${day.methods.map((method) => methodNames[method] ?? method).join(', ')}${day.corrected ? ' (corregida)' : ''}`]);
    }
    row(['Total', '', '', '', hours(employee.totals.ordinaryMinutes), hours(employee.totals.overtimeMinutes), `${employee.totals.absences} falta(s) · ${employee.totals.onSiteDays} presenciales · ${employee.totals.teleworkDays} teletrabajo`, ''], true);
  }
  if (doc.y + 30 > bottom) doc.addPage();
  doc.moveDown(1).font('Helvetica').fontSize(8).fillColor('#496263').text(
    `Integridad de las checadas: ${log.integrity.ok ? 'correcta' : `ALTERADA — ${log.integrity.reason ?? ''}`} (${log.integrity.total} checadas selladas en cadena). Documento generado por ${log.system} para ${log.company.legalName}.`,
    margin, doc.y, { width: doc.page.width - margin * 2 });
  doc.end();
  return done;
}
