import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PAYROLL_RULES } from '@relochecador/payroll-rules';
import { buildPrenominaWorkbook, buildPunchesWorkbook } from './excel.js';

describe('Reportes Excel (exceljs)', () => {
  it('genera checadas_<periodo>.xlsx con encabezados y filas de checadas', async () => {
    const buf = await buildPunchesWorkbook({
      companyName: 'Empresa Demo',
      timezone: 'America/Mexico_City',
      start: '2026-12-07',
      end: '2026-12-13',
      punches: [
        {
          id: 'p1',
          companyId: 'c1',
          employeeId: 'e1',
          employeeNumber: '0001',
          employeeName: 'Ana López',
          branchId: 'b1',
          branchName: 'Matriz',
          type: 'IN',
          at: '2026-12-08T05:02:00.000Z',
          offlineCapturedAt: '2026-12-07T15:02:00.000Z',
          lat: 19.4326,
          lng: -99.1332,
          accuracy: 14,
          distanceM: 12.4,
          status: 'OK',
          reason: null,
          deviceId: null,
        },
      ],
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    const ws = wb.getWorksheet('Checadas');
    expect(ws).toBeDefined();
    expect(ws!.rowCount).toBeGreaterThanOrEqual(2);
    expect(String(ws!.getRow(2).getCell(1).value)).toBe('0001');
    expect(String(ws!.getRow(2).getCell(2).value)).toBe('Ana López');
    expect(ws!.getRow(2).getCell(3).value).toBe('2026-12-07');
    expect(ws!.getRow(2).getCell(4).value).toBe('09:02');
    expect(ws!.getRow(2).getCell(5).value).toBe('Entrada');
    expect(ws!.getRow(2).getCell(9).value).toBe('Aprobada');
    expect(wb.getWorksheet('Asistencia')!.getRow(2).getCell(3).value).toBe('09:02 Entrada');
    expect(wb.getWorksheet('Cómo leer')).toBeDefined();
  });

  it('genera prenomina_<periodo>.xlsx con las 4 hojas (Resumen con fórmulas, Incidencias, Asistencia, Reglas)', async () => {
    const buf = await buildPrenominaWorkbook({
      companyName: 'Empresa Demo',
      start: '2026-12-07',
      end: '2026-12-08',
      dates: ['2026-12-07', '2026-12-08'],
      rules: {
        ...DEFAULT_PAYROLL_RULES,
        id: 'r1',
        companyId: 'c1',
        version: 1,
        validFrom: '2026-12-01T00:00:00.000Z',
      },
      lines: [
        {
          employeeId: 'e1',
          employeeNumber: '0001',
          employeeName: 'Ana López',
          dailySalary: 500,
          frequency: 'WEEKLY',
          totalDays: 2,
          paidDays: 2,
          absences: 0,
          lates: 1,
          absencesFromLates: 0,
          effectiveAbsences: 0,
          seventhDayDeductionDays: 0,
          absenceDeduction: 0,
          earlyLeaveMinutes: 0,
          earlyLeaveDeduction: 0,
          breakExceededMinutes: 0,
          breakDeduction: 0,
          overtimeDoubleHours: 2,
          overtimeTripleHours: 0,
          overtimePay: 250,
          holidayWorkedDays: 0,
          holidayExtraPay: 0,
          basePay: 1000,
          netVariablePay: 1250,
          dayCodes: { '2026-12-07': 'R', '2026-12-08': 'A' },
        },
      ],
      incidents: [
        {
          id: 'i1',
          companyId: 'c1',
          employeeId: 'e1',
          employeeNumber: '0001',
          employeeName: 'Ana López',
          date: '2026-12-07',
          kind: 'LATE',
          minutes: 15,
          justified: false,
          justificationNote: null,
          approvedBy: null,
        },
      ],
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((s) => s.name)).toEqual(['Resumen', 'Incidencias', 'Asistencia', 'Reglas']);

    // Verificar que la celda de Neto Variable en Resumen contiene fórmula de Excel real (PLAN.md sección 8)
    const resumen = wb.getWorksheet('Resumen')!;
    const netCell = resumen.getRow(4).getCell(13).value as { formula?: string };
    expect(typeof netCell).toBe('object');
    expect(netCell.formula).toBeTruthy();

    // Matriz de asistencia tiene códigos R y A
    const asistencia = wb.getWorksheet('Asistencia')!;
    expect(asistencia.getRow(4).getCell(3).value).toBe('R');
    expect(asistencia.getRow(4).getCell(4).value).toBe('A');
  });
});
