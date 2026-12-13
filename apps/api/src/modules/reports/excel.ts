import ExcelJS from 'exceljs';
import type { AccountingLayout, EmployeePayrollSummary, IncidentDto, PayrollPeriodSnapshot, PayrollRuleSetDto, PunchDto } from '@relochecador/shared';
import { payrollPostings } from './payroll-accounting.js';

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

export async function buildPunchesWorkbook(input: {
  companyName: string;
  start: string;
  end: string;
  punches: PunchDto[];
}): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.title = `Checadas · ${input.companyName} · ${input.start} a ${input.end}`;
  const sheet = book.addWorksheet('Checadas');
  headers(sheet, ['Número', 'Empleado', 'Fecha y hora (UTC)', 'Tipo', 'Sucursal',
    'Distancia (m)', 'Precisión (m)', 'Estado', 'Motivo']);
  sheet.getColumn(2).width = 30;
  sheet.getColumn(3).width = 30;
  for (const punch of input.punches) {
    sheet.addRow([punch.employeeNumber ?? punch.employeeId, punch.employeeName, punch.at,
      punch.type, punch.branchName ?? punch.branchId, punch.distanceM, punch.accuracy, punch.status, punch.reason]);
  }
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
