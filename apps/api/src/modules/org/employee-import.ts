import ExcelJS from 'exceljs';
import { checkArchive } from '../reports/payroll-export.js';

export interface ParsedEmployee { line: number; number: string; name: string; dailySalary: number | null }

const maxRows = 500;
const norm = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const numberKeys = ['clave', 'codigo', 'codigoempleado', 'clavempleado', 'claveempleado', 'numeroempleado', 'numempleado', 'noempleado', 'numero', 'nocodigo'];
const nameKeys = ['nombre', 'nombrecompleto', 'nombreempleado', 'nombredelempleado', 'trabajador', 'nombredeltrabajador'];
const lastKeys = ['apellidopaterno', 'paterno'];
const motherKeys = ['apellidomaterno', 'materno'];
const salaryKeys = ['salariodiario', 'sueldodiario', 'salario', 'sueldo', 'sd', 'salariodiarionominal'];

/** Divide una línea CSV respetando comillas. */
function csvRows(text: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      row.push(cell); cell = '';
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function decode(bytes: Buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function parseSalary(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  let text = String(value ?? '').replace(/[\s$]/g, '');
  if (!text) return null;
  text = /^\d+,\d{1,2}$/.test(text) ? text.replace(',', '.') : text.replace(/,/g, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Lee la tabla (primera hoja de un XLSX o un CSV) como filas de texto/números. */
async function tableRows(fileName: string, bytes: Buffer): Promise<unknown[][]> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    checkArchive(bytes);
    const book = new ExcelJS.Workbook();
    try { await book.xlsx.load(bytes as unknown as ExcelJS.Buffer); }
    catch { throw new Error('El archivo no es un libro XLSX válido'); }
    const sheet = book.worksheets[0];
    if (!sheet) throw new Error('El libro no tiene hojas');
    const rows: unknown[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, column) => { cells[column - 1] = typeof cell.value === 'object' && cell.value !== null && 'result' in cell.value ? cell.value.result : cell.text; });
      rows.push(cells);
    });
    return rows;
  }
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    if (bytes.length > 1_000_000) throw new Error('El archivo es demasiado grande (máximo 1 MB)');
    const text = decode(bytes);
    const first = text.split(/\r?\n/, 1)[0] ?? '';
    const delimiter = [';', '\t', ','].map((item) => [item, first.split(item).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
    return csvRows(text, delimiter);
  }
  throw new Error('Usa un archivo Excel (.xlsx) o CSV');
}

/** Detecta las columnas por su encabezado (acentos y mayúsculas no importan) y devuelve los empleados del archivo. */
export async function parseEmployeeFile(fileName: string, bytes: Buffer): Promise<ParsedEmployee[]> {
  const table = await tableRows(fileName, bytes);
  const headerIndex = table.slice(0, 15).findIndex((row) => {
    const keys = row.map(norm);
    return keys.some((key) => numberKeys.includes(key)) && keys.some((key) => nameKeys.includes(key));
  });
  if (headerIndex < 0) {
    throw new Error('No encontré las columnas. El archivo necesita encabezados «Código» (o «Clave») y «Nombre»; el «Sueldo diario» es opcional.');
  }
  const keys = table[headerIndex]!.map(norm);
  const at = (list: string[]) => keys.findIndex((key) => list.includes(key));
  const [numberAt, nameAt, lastAt, motherAt, salaryAt] = [at(numberKeys), at(nameKeys), at(lastKeys), at(motherKeys), at(salaryKeys)];
  const rows: ParsedEmployee[] = [];
  for (let index = headerIndex + 1; index < table.length; index++) {
    const row = table[index]!;
    const number = String(row[numberAt] ?? '').trim();
    const name = [row[nameAt], lastAt >= 0 ? row[lastAt] : '', motherAt >= 0 ? row[motherAt] : '']
      .map((part) => String(part ?? '').trim()).filter(Boolean).join(' ');
    if (!number && !name) continue;
    rows.push({ line: index + 1, number, name, dailySalary: salaryAt >= 0 ? parseSalary(row[salaryAt]) : null });
    if (rows.length > maxRows) throw new Error(`El archivo tiene más de ${maxRows} empleados; divídelo en partes.`);
  }
  if (!rows.length) throw new Error('El archivo no tiene empleados debajo de los encabezados');
  return rows;
}
