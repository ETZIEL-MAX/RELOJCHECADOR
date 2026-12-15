import ExcelJS from 'exceljs';
import type { AccountingLayout, AttendanceReportDto, AttendanceStatus, EmployeePayrollSummary, IncidentDto, PayrollPeriodSnapshot, PayrollRuleSetDto, PunchDto } from '@relochecador/shared';
import { payrollPostings } from './payroll-accounting.js';
import { localClock } from '../../period-range.js';

function headers(sheet: ExcelJS.Worksheet, labels: string[]) {
  const row = sheet.addRow(labels);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF183447' } };
  for (const [index, label] of labels.entries()) {
    sheet.getColumn(index + 1).width = Math.max(15, label.length + 4);
  }
  sheet.views = [{ state: 'frozen', ySplit: row.number }];
  sheet.autoFilter = { from: { row: row.number, column: 1 }, to: { row: row.number, column: labels.length } };
}

function context(sheet: ExcelJS.Worksheet, input: { companyName: string; start: string; end: string }) {
  sheet.addRow([input.companyName]);
  sheet.addRow([input.start, input.end]);
}

export async function buildAccountingWorkbook(input: {
  companyName: string; start: string; end: string;
  fiscal: NonNullable<PayrollPeriodSnapshot['fiscal']>['result']; layout: AccountingLayout;
}): Promise<Buffer> {
  const postings = payrollPostings(input.fiscal, input.layout.config);
  const book = new ExcelJS.Workbook();
  const totals = book.addWorksheet('Póliza');
  context(totals, input);
  totals.addRow(['Devengo', input.end, 'Pago previsto', input.fiscal.paymentDate, 'Versión de plantilla', input.layout.version]);
  totals.addRow([input.layout.config.name]);
  headers(totals, ['Cuenta', 'Debe (MXN)', 'Haber (MXN)']);
  const accountTotals = new Map<string, { debit: number; credit: number }>();
  for (const row of postings) {
    const total = accountTotals.get(row.account) ?? { debit: 0, credit: 0 };
    total.debit += Math.round(row.debit * 100);
    total.credit += Math.round(row.credit * 100);
    accountTotals.set(row.account, total);
  }
  let debit = 0;
  let credit = 0;
  for (const [account, total] of [...accountTotals].sort(([a], [b]) => a.localeCompare(b, 'es'))) {
    totals.addRow([account, total.debit / 100, total.credit / 100]);
    debit += total.debit;
    credit += total.credit;
  }
  totals.addRow(['Total', debit / 100, credit / 100]).font = { bold: true };
  totals.addRow(['Diferencia', (debit - credit) / 100]);
  totals.getColumn(1).width = 31;
  totals.getColumn(2).numFmt = totals.getColumn(3).numFmt = '#,##0.00';

  const detail = book.addWorksheet('Detalle por empleado');
  context(detail, input);
  headers(detail, ['Cuenta', 'Número', 'Empleado', 'Concepto', 'Debe (MXN)', 'Haber (MXN)']);
  for (const row of postings) detail.addRow([row.account, row.employeeNumber, row.employeeName, row.concept, row.debit, row.credit]);
  detail.getColumn(1).width = 31;
  detail.getColumn(3).width = 29;
  detail.getColumn(4).width = 45;
  detail.getColumn(5).numFmt = detail.getColumn(6).numFmt = '#,##0.00';
  return Buffer.from(await book.xlsx.writeBuffer());
}

export async function buildFiscalWorkbook(input: {
  companyName: string; start: string; end: string; fiscal: NonNullable<PayrollPeriodSnapshot['fiscal']>['result'];
}): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet('Nómina');
  context(summary, input);
  summary.addRow(['Fecha de pago', input.fiscal.paymentDate, 'Tabla fiscal', input.fiscal.table.version]);
  headers(summary, ['Número', 'Empleado', 'SBC diario', 'Percepciones', 'Base gravable', 'ISR causado', 'Subsidio',
    'ISR retenido', 'Cuotas obreras', 'Deducciones', 'Neto', 'Cuotas patronales', 'Costo patronal']);
  summary.getColumn(2).width = 29;
  for (let col = 3; col <= 13; col++) summary.getColumn(col).numFmt = '#,##0.00';

  const details = book.addWorksheet('Conceptos');
  context(details, input);
  headers(details, ['Número', 'Empleado', 'Tipo', 'Clave', 'Concepto', 'Importe', 'Exento']);
  details.getColumn(5).width = 32;
  details.getColumn(6).numFmt = details.getColumn(7).numFmt = '#,##0.00';

  const contributions = book.addWorksheet('Cuotas y aportaciones');
  context(contributions, input);
  headers(contributions, ['Número', 'Empleado', 'Clave', 'Base', 'Cuota obrera', 'Cuota patronal']);
  for (let col = 4; col <= 6; col++) contributions.getColumn(col).numFmt = '#,##0.00';

  for (const line of input.fiscal.lines) {
    const person = [line.employeeNumber, line.employeeName];
    summary.addRow([...person, line.dailySbc, line.gross, line.taxable, line.isr, line.subsidy, line.isrWithheld,
      line.workerContributions, line.totalDeductions, line.net, line.employerContributions, line.employerCost]);
    for (const item of line.perceptions) details.addRow([...person, 'Percepción', item.code, item.label, item.amount, item.taxExempt]);
    for (const item of line.deductions) details.addRow([...person, 'Deducción', item.code, item.label, item.amount, null]);
    for (const item of line.contributions) contributions.addRow([...person, item.code, item.base, item.worker, item.employer]);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

const punchTypeLabels: Record<PunchDto['type'], string> = {
  IN: 'Entrada', OUT: 'Salida', BREAK_OUT: 'Inicio de comida o descanso', BREAK_IN: 'Fin de comida o descanso',
  VISIT_IN: 'Inicio de visita', VISIT_OUT: 'Fin de visita',
};
const punchStatusLabels: Record<PunchDto['status'], string> = { OK: 'Aprobada', REVIEW: 'En revisión', REJECTED: 'Rechazada' };
const punchReasonLabels: Record<string, string> = {
  LOW_GPS_ACCURACY: 'Ubicación poco precisa', OUTSIDE_GEOFENCE: 'Fuera del área de la sucursal',
  OUTSIDE_CLIENT_GEOFENCE: 'Fuera del área del cliente', SUSPICIOUS_GPS: 'Ubicación sospechosa',
  OFFLINE_LOCATION_UNAVAILABLE: 'Sin ubicación', OFFLINE_SYNC: 'Sincronizada para revisión',
  DUPLICATE_PUNCH: 'Checada repetida', IMPOSSIBLE_JUMP: 'Cambio de ubicación imposible',
  INVALID_LOCATION: 'Ubicación inválida', MANUAL_REJECTION: 'Rechazada por una persona administradora',
  BIOMETRY_PENDING: 'Identidad pendiente', FACE_LIVENESS_FAILED: 'No se confirmó la presencia',
  FACE_MISMATCH: 'Rostro no coincidente', FACE_MATCH_UNCERTAIN: 'Coincidencia facial incierta',
};

export async function buildPunchesWorkbook(input: {
  companyName: string;
  timezone: string;
  start: string;
  end: string;
  punches: PunchDto[];
}): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.title = `Checadas · ${input.companyName} · ${input.start} a ${input.end}`;
  const clock = localClock(input.timezone);
  const sheet = book.addWorksheet('Checadas');
  headers(sheet, ['Clave de empleado', 'Empleado', 'Fecha', 'Hora', 'Movimiento', 'Lugar',
    'Distancia (m)', 'Precisión (m)', 'Estado', 'Motivo']);
  sheet.getColumn(2).width = 30;
  sheet.getColumn(5).width = 29;
  sheet.getColumn(10).width = 38;
  const attendance = new Map<string, { number: string; name: string; dates: Map<string, string[]> }>();
  for (const punch of input.punches) {
    const { date, localTime } = clock(new Date(punch.offlineCapturedAt ?? punch.at));
    const reason = punch.reason ? punchReasonLabels[punch.reason] ?? `Otro motivo: ${punch.reason}` : '';
    sheet.addRow([punch.employeeNumber ?? punch.employeeId, punch.employeeName ?? '', date, localTime,
      punchTypeLabels[punch.type], punch.clientSiteName ?? punch.branchName ?? punch.branchId,
      punch.distanceM, punch.accuracy, punchStatusLabels[punch.status], reason]);
    const employee = attendance.get(punch.employeeId) ?? {
      number: punch.employeeNumber ?? punch.employeeId, name: punch.employeeName ?? '', dates: new Map<string, string[]>(),
    };
    const events = employee.dates.get(date) ?? [];
    events.push(`${localTime} ${punchTypeLabels[punch.type]}${punch.status === 'OK' ? '' : ` (${punchStatusLabels[punch.status]})`}`);
    employee.dates.set(date, events);
    attendance.set(punch.employeeId, employee);
  }
  const dates: string[] = [];
  for (let day = new Date(`${input.start}T00:00:00Z`); day.toISOString().slice(0, 10) <= input.end; day.setUTCDate(day.getUTCDate() + 1))
    dates.push(day.toISOString().slice(0, 10));
  const week = book.addWorksheet('Asistencia');
  headers(week, ['Clave de empleado', 'Empleado', ...dates]);
  week.getColumn(2).width = 30;
  for (let column = 3; column <= dates.length + 2; column++) week.getColumn(column).width = 30;
  for (const employee of [...attendance.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'))) {
    const row = week.addRow([employee.number, employee.name, ...dates.map((date) => (employee.dates.get(date) ?? []).join('\n'))]);
    row.alignment = { vertical: 'top', wrapText: true };
  }
  const help = book.addWorksheet('Cómo leer');
  headers(help, ['Campo', 'Significado y ejemplo']);
  help.getColumn(1).width = 25; help.getColumn(2).width = 95;
  for (const row of [
    ['Periodo', `Del ${input.start} al ${input.end}; horario de ${input.timezone}.`],
    ['Clave de empleado', 'Identificador del empleado en la empresa; por ejemplo 0001.'],
    ['Fecha y hora', 'Momento de la checada en la zona horaria de la empresa. Si se sincronizó después, se usa la hora de captura.'],
    ['Movimiento', 'Tipo de registro; por ejemplo Entrada o Salida.'],
    ['Lugar', 'Sucursal o punto de visita asociado a la checada.'],
    ['Estado', 'Aprobada, En revisión o Rechazada; los registros rechazados se muestran para consulta.'],
    ['Motivo', 'Explica por qué una checada requiere atención o fue rechazada.'],
    ['Distancia (m)', 'Distancia aproximada entre la ubicación y el lugar de trabajo, en metros.'],
    ['Precisión (m)', 'Margen de error reportado por el dispositivo, en metros; por ejemplo 20 m.'],
    ['Asistencia', 'Muestra solo personas con checadas en el periodo. Una celda vacía no confirma una falta.'],
    ['CONTPAQi', 'Este reporte es para consulta. No se ha validado como archivo de importación a CONTPAQi.'],
  ]) help.addRow(row).alignment = { vertical: 'top', wrapText: true };
  return Buffer.from(await book.xlsx.writeBuffer());
}

export async function buildPrenominaWorkbook(input: {
  companyName: string;
  start: string;
  end: string;
  dates: string[];
  rules: PayrollRuleSetDto;
  lines: EmployeePayrollSummary[];
  incidents: IncidentDto[];
}): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet('Resumen');
  context(summary, input);
  headers(summary, ['Número', 'Empleado', 'Salario diario', 'Días pagados', 'Faltas',
    'Retardos', 'Faltas por retardos', 'Descuento faltas', 'Descuento salida anticipada',
    'Importe horas extra', 'Importe festivos', 'Sueldo base', 'Neto variable',
    'Horas dobles', 'Horas triples', 'Días del periodo']);
  summary.getColumn(2).width = 30;
  for (const column of [3, 8, 9, 10, 11, 12, 13]) summary.getColumn(column).numFmt = '#,##0.00';
  for (const line of input.lines) {
    const row = summary.rowCount + 1;
    summary.addRow([line.employeeNumber, line.employeeName, line.dailySalary, line.paidDays,
      line.absences, line.lates, line.absencesFromLates, line.absenceDeduction, line.earlyLeaveDeduction,
      line.overtimePay, line.holidayExtraPay, { formula: `ROUND(C${row}*P${row},2)`, result: line.basePay },
      { formula: `ROUND(L${row}-H${row}-I${row}+J${row}+K${row},2)`, result: line.netVariablePay },
      line.overtimeDoubleHours, line.overtimeTripleHours, line.totalDays]);
  }

  const incidents = book.addWorksheet('Incidencias');
  context(incidents, input);
  headers(incidents, ['Número', 'Empleado', 'Fecha', 'Incidencia', 'Minutos', 'Justificada', 'Nota', 'Aprobó', 'Revisión (UTC)']);
  for (const incident of input.incidents) {
    incidents.addRow([incident.employeeNumber ?? incident.employeeId, incident.employeeName, incident.date,
      incident.kind, incident.minutes, incident.justified ? 'Sí' : 'No', incident.justificationNote, incident.approvedBy, incident.reviewedAt]);
  }

  const attendance = book.addWorksheet('Asistencia');
  context(attendance, input);
  headers(attendance, ['Número', 'Empleado', ...input.dates]);
  attendance.getColumn(2).width = 30;
  for (const line of input.lines) {
    attendance.addRow([line.employeeNumber, line.employeeName, ...input.dates.map((date) => line.dayCodes[date])]);
  }
  if (input.dates.length && input.lines.length) {
    const colors = { A: 'FFC6EFCE', R: 'FFFFEB9C', F: 'FFFFC7CE', D: 'FFE5E7EB',
      J: 'FFCFE2FF', FT: 'FFE9D5FF', OM: 'FFFED7AA' };
    attendance.addConditionalFormatting({
      ref: `C4:${attendance.getRow(attendance.rowCount).getCell(input.dates.length + 2).address}`,
      rules: Object.entries(colors).map(([code, color], index) => ({
        type: 'cellIs',
        operator: 'equal',
        formulae: [`"${code}"`],
        priority: index + 1,
        style: { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: color } } },
      })),
    });
  }

  const rules = book.addWorksheet('Reglas');
  context(rules, input);
  headers(rules, ['Parámetro', 'Valor']);
  rules.getColumn(1).width = 38;
  rules.getColumn(2).width = 30;
  for (const [name, value] of Object.entries(input.rules)) rules.addRow([name, value]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

const attendanceMarks: Record<AttendanceStatus, [short: string, label: string]> = {
  ON_TIME: ['A', 'A tiempo'], LATE: ['R', 'Retardo'], ABSENT: ['F', 'Falta'], INCOMPLETE: ['I', 'Falta una checada'],
  NOT_CHECKED: ['S', 'Sin checar'], JUSTIFIED: ['J', 'Justificado'], REST: ['D', 'Descanso'], HOLIDAY: ['FEST', 'Festivo'],
  UPCOMING: ['', 'Por venir'], NOT_HIRED: ['', 'Aún no ingresaba'],
};

export async function buildAttendanceWorkbook(input: AttendanceReportDto & { companyName: string; branchName: string }): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.title = `Asistencia · ${input.companyName} · ${input.start} a ${input.end}`;
  const branches = new Map(input.branches.map((branch) => [branch.id, branch.name]));
  const summary = book.addWorksheet('Resumen');
  headers(summary, ['Clave', 'Empleado', 'Sucursal', ...input.dates, 'Asistencias', 'Retardos', 'Faltas']);
  summary.getColumn(2).width = 30;
  summary.getColumn(3).width = 22;
  for (const employee of input.employees) {
    const count = (...statuses: AttendanceStatus[]) => employee.days.filter((day) => statuses.includes(day.status)).length;
    summary.addRow([employee.number, employee.name, branches.get(employee.branchId) ?? '',
      ...employee.days.map((day) => attendanceMarks[day.status][0]),
      count('ON_TIME', 'LATE', 'INCOMPLETE'), count('LATE'), count('ABSENT')]);
  }
  const detail = book.addWorksheet('Detalle');
  headers(detail, ['Fecha', 'Sucursal', 'Clave', 'Empleado', 'Estado', 'Entrada', 'Salida', 'Minutos de retardo', 'Por revisar']);
  detail.getColumn(4).width = 30;
  for (const employee of input.employees) {
    for (const day of employee.days) {
      if (day.status === 'UPCOMING' || day.status === 'NOT_HIRED') continue;
      detail.addRow([day.date, branches.get(employee.branchId) ?? '', employee.number, employee.name,
        attendanceMarks[day.status][1], day.firstIn ?? '', day.lastOut ?? '', day.lateMin || '', day.review ? 'Sí' : '']);
    }
  }
  const help = book.addWorksheet('Cómo leer');
  headers(help, ['Marca', 'Significado']);
  help.getColumn(2).width = 70;
  help.addRow(['Sucursal', `${input.branchName}. Cada persona aparece en su sucursal asignada.`]);
  help.addRow(['Periodo', `Del ${input.start} al ${input.end}`]);
  for (const [short, label] of Object.values(attendanceMarks)) if (short) help.addRow([short, label]);
  return Buffer.from(await book.xlsx.writeBuffer());
}
