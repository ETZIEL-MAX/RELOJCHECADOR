import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseEmployeeFile, parseSalary } from './employee-import.js';

describe('importar empleados desde CONTPAQi', () => {
  it('lee un CSV con punto y coma, acentos, comillas y apellidos separados', async () => {
    const csv = '﻿Reporte de empleados\r\nCódigo;Nombre;Apellido paterno;Apellido materno;Sueldo diario\r\n' +
      '001;"María José";Pérez;"López, Jr.";"$1,234.50"\r\n002;Luis;Ramos;;350,5\r\n\r\n';
    const rows = await parseEmployeeFile('empleados.csv', Buffer.from(csv, 'utf8'));
    expect(rows).toEqual([
      { line: 3, number: '001', name: 'María José Pérez López, Jr.', dailySalary: 1234.5 },
      { line: 4, number: '002', name: 'Luis Ramos', dailySalary: 350.5 },
    ]);
  });

  it('lee un XLSX y reconoce encabezados con otro nombre; el sueldo es opcional', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Empleados');
    sheet.addRow(['Clave empleado', 'Nombre completo']);
    sheet.addRow([15, 'Ana Torres']);
    const bytes = Buffer.from(await book.xlsx.writeBuffer());
    expect(await parseEmployeeFile('lista.xlsx', bytes)).toEqual([{ line: 2, number: '15', name: 'Ana Torres', dailySalary: null }]);
  });

  it('un CSV en Windows-1252 conserva los acentos', async () => {
    const bytes = Buffer.from('Código,Nombre\n7,José Muñoz\n', 'latin1');
    expect((await parseEmployeeFile('a.csv', bytes))[0]?.name).toBe('José Muñoz');
  });

  it('explica qué falta cuando no hay encabezados o el formato no sirve', async () => {
    await expect(parseEmployeeFile('a.csv', Buffer.from('uno,dos\n1,2\n'))).rejects.toThrow(/Código/);
    await expect(parseEmployeeFile('a.pdf', Buffer.from('x'))).rejects.toThrow(/Excel/);
    await expect(parseEmployeeFile('a.xlsx', Buffer.from('no es un zip'))).rejects.toThrow(/XLSX/);
    await expect(parseEmployeeFile('a.csv', Buffer.from('Código,Nombre\n'))).rejects.toThrow(/no tiene empleados/);
  });

  it('interpreta importes con símbolo, miles y coma decimal', () => {
    expect([parseSalary('$1,200'), parseSalary('250,75'), parseSalary(''), parseSalary('0'), parseSalary('abc')]).toEqual([1200, 250.75, null, null, null]);
  });
});
