import { inflateRawSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import type { ExportConcept, ExportTemplateInput, PayrollPeriodSnapshot } from '@relochecador/shared';

export const templateSampleBytes = 1_000_000;
const expandedLimit = 12_000_000;

/** Valida la expansión real antes de entregar un XLSX subido al lector de Excel. */
export function checkArchive(buffer: Buffer) {
  const invalid = () => new Error('Usa un archivo XLSX estándar sin contraseña y de hasta 1 MB');
  if (buffer.length < 22 || buffer.length > templateSampleBytes) throw invalid();
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buffer.length || end + 22 + buffer.readUInt16LE(end + 20) !== buffer.length ||
      buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6)) throw invalid();
  const count = buffer.readUInt16LE(end + 10);
  const directory = buffer.readUInt32LE(end + 16);
  if (!count || count > 200 || buffer.readUInt16LE(end + 8) !== count ||
      directory + buffer.readUInt32LE(end + 12) !== end) throw invalid();
  let cursor = directory;
  let expanded = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || buffer.readUInt32LE(cursor) !== 0x02014b50) throw invalid();
    const method = buffer.readUInt16LE(cursor + 10);
    const stored = buffer.readUInt32LE(cursor + 20);
    const size = buffer.readUInt32LE(cursor + 24);
    const local = buffer.readUInt32LE(cursor + 42);
    expanded += size;
    if (expanded > expandedLimit || (buffer.readUInt16LE(cursor + 8) & 1) ||
        local + 30 > directory || buffer.readUInt32LE(local) !== 0x04034b50) throw invalid();
    const data = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (data + stored > directory) throw invalid();
    if (method === 0) {
      if (stored !== size) throw invalid();
    } else if (method === 8) {
      try {
        if (inflateRawSync(buffer.subarray(data, data + stored), { maxOutputLength: Math.max(1, size) }).length !== size) throw invalid();
      } catch { throw invalid(); }
    } else {
      throw invalid();
    }
    cursor += 46 + buffer.readUInt16LE(cursor + 28) + buffer.readUInt16LE(cursor + 30) + buffer.readUInt16LE(cursor + 32);
  }
  if (cursor !== end) throw invalid();
}

export async function validateExportSample(config: ExportTemplateInput, sample: Buffer) {
  checkArchive(sample);
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(sample as unknown as ExcelJS.Buffer);
  } catch {
    throw new Error('El archivo no es un libro XLSX válido');
  }
  const sheet = book.getWorksheet(config.sheetName);
  if (!sheet) throw new Error(`No se encontró la hoja «${config.sheetName}» en el archivo de ejemplo`);
  const row = sheet.getRow(config.headerRow);
  const mismatched = config.columns.findIndex((column, index) => {
    const value = row.getCell(index + 1).value;
    return typeof value !== 'string' || value.trim() !== column.header;
  });
  if (mismatched !== -1) throw new Error(`La columna ${mismatched + 1} debe coincidir con «${config.columns[mismatched]?.header}»`);
  let extra = false;
  row.eachCell((cell, index) => { if (index > config.columns.length && cell.text.trim()) extra = true; });
  if (extra) throw new Error('La fila de encabezados tiene más columnas que la plantilla');
}

export interface Movement {
  employee: string;
  concept: ExportConcept;
  date: string;
  quantity: number;
  amount: number;
  unit: 'Días' | 'Horas' | 'Minutos';
}

function money(amount: number) { return Math.round(amount * 100) / 100; }

export function payrollMovements(snapshot: PayrollPeriodSnapshot): Movement[] {
  const { preview, incidents } = snapshot;
  const absences = new Map<string, string[]>();
  for (const incident of incidents) {
    if (incident.justified || (incident.kind !== 'ABSENCE' && !(incident.kind === 'MISSING_PUNCH' && preview.rules.missingPunchIsAbsence))) continue;
    const dates = absences.get(incident.employeeId);
    if (dates) dates.push(incident.date);
    else absences.set(incident.employeeId, [incident.date]);
  }
  return preview.lines.flatMap((line) => {
    const employee = line.employeeNumber;
    const add = (concept: ExportConcept, quantity: number, amount: number, unit: Movement['unit'], date = preview.end): Movement =>
      ({ employee, concept, quantity, amount, unit, date });
    const double = money(line.overtimeDoubleHours * line.dailySalary / 4);
    const seventh = Math.max(0, money(line.absenceDeduction - line.effectiveAbsences * line.dailySalary));
    return [
      ...(absences.get(line.employeeId) ?? []).map((date) => add('ABSENCE', 1, line.dailySalary, 'Días', date)),
      add('LATE_CONVERSION', line.absencesFromLates, money(line.absencesFromLates * line.dailySalary), 'Días'),
      add('SEVENTH_DAY', seventh ? line.seventhDayDeductionDays : 0, seventh, 'Días'),
      add('EARLY_LEAVE', line.earlyLeaveDeduction ? line.earlyLeaveMinutes : 0, line.earlyLeaveDeduction, 'Minutos'),
      add('OVERTIME_DOUBLE', line.overtimeDoubleHours, double, 'Horas'),
      add('OVERTIME_TRIPLE', line.overtimeTripleHours, money(line.overtimePay - double), 'Horas'),
      add('HOLIDAY', line.holidayExtraPay ? line.holidayWorkedDays : 0, line.holidayExtraPay, 'Días'),
    ].filter((movement) => movement.quantity > 0 || movement.amount > 0);
  });
}

export function validateExportMovements(snapshot: PayrollPeriodSnapshot) {
  const config = snapshot.exportTemplate?.config;
  if (!config) throw new Error('Configura una plantilla de exportación antes de cerrar');
  const missing = [...new Set(payrollMovements(snapshot).filter((move) => !config.concepts[move.concept]).map(({ concept }) => concept))];
  if (missing.length) throw new Error(`Faltan claves de concepto en la plantilla: ${missing.join(', ')}`);
}

export async function buildExternalPayrollWorkbook(snapshot: PayrollPeriodSnapshot) {
  validateExportMovements(snapshot);
  const config = snapshot.exportTemplate!.config;
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(config.sheetName);
  sheet.getRow(config.headerRow).values = config.columns.map(({ header }) => header);
  sheet.getRow(config.headerRow).font = { bold: true };
  const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
  for (const move of payrollMovements(snapshot)) {
    const cells = {
      EMPLOYEE: move.employee, CONCEPT: config.concepts[move.concept]!,
      DATE: date(move.date), START: date(snapshot.preview.start), END: date(snapshot.preview.end),
      QUANTITY: move.quantity, AMOUNT: move.amount, UNIT: move.unit,
    };
    const row = sheet.addRow(config.columns.map(({ field, value }) => field === 'CONSTANT' ? value ?? '' : cells[field]));
    row.eachCell((cell) => { if (cell.value instanceof Date) cell.numFmt = 'yyyy-mm-dd'; });
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
