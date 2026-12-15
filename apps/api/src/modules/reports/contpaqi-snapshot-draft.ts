import type { ExportConcept, PayrollPeriodSnapshot } from '@relochecador/shared';
import { buildContpaqiClockDraft, type ContpaqiClockDraftEmployee } from './contpaqi-clock-draft.js';
import { payrollMovements } from './payroll-export.js';

/** Parámetros que deben obtenerse de la configuración real de CONTPAQi. */
export interface ContpaqiDraftSettings {
  employeePrefix: string;
  movementPrefix: string;
  year: string;
  periodType: string;
  periodNumber: string;
  dateFormat: 'DD/MM/YYYY' | 'YYYY-MM-DD';
  decimalSeparator: '.' | ',';
  decimals: 0 | 2;
  concepts: Partial<Record<ExportConcept, { description: string; value: 'quantity' | 'amount' }>>;
}

/** Construye solo un borrador para comprobar formato; no modifica ni cierra la nómina. */
export function buildContpaqiSnapshotDraft(snapshot: PayrollPeriodSnapshot, settings: ContpaqiDraftSettings): Buffer {
  if ((snapshot.preview.pendingIncidentCount ?? 0) > 0 || snapshot.incidents.some((item) => !item.reviewedAt && !(item.justified && item.approvedBy)))
    throw new Error('Hay incidencias pendientes; resuélvelas antes de generar movimientos');
  if (!['DD/MM/YYYY', 'YYYY-MM-DD'].includes(settings.dateFormat) || !['.', ','].includes(settings.decimalSeparator)
      || ![0, 2].includes(settings.decimals)) throw new Error('Los formatos de fecha o cantidad no son válidos');
  const employees = snapshot.preview.lines.map((line) => line.employeeNumber.trim());
  if (employees.some((code) => !code) || new Set(employees).size !== employees.length)
    throw new Error('Cada empleado debe tener una clave única');
  if (snapshot.preview.lines.some((line) => line.breakDeduction !== 0))
    throw new Error('El descuento de comida aún no tiene una equivalencia validada para CONTPAQi');
  const movements = payrollMovements(snapshot);
  if (!movements.length) throw new Error('No hay movimientos para exportar en el periodo');
  const grouped = new Map<string, ContpaqiClockDraftEmployee>();
  for (const move of movements) {
    const mapping = settings.concepts[move.concept];
    if (!mapping || !mapping.description.trim() || !['quantity', 'amount'].includes(mapping.value))
      throw new Error(`Falta configurar el concepto ${move.concept}`);
    const amount = mapping.value === 'quantity' ? move.quantity : move.amount;
    if (!Number.isFinite(amount) || amount < 0) throw new Error('El valor del movimiento no es válido');
    if (settings.decimals === 0 && !Number.isInteger(amount)) throw new Error('El valor tiene decimales y la configuración no los permite');
    const value = amount.toFixed(settings.decimals).replace('.', settings.decimalSeparator);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(move.date) || Number.isNaN(Date.parse(`${move.date}T00:00:00Z`))
        || new Date(`${move.date}T00:00:00Z`).toISOString().slice(0, 10) !== move.date)
      throw new Error('La fecha del movimiento no es válida');
    const date = settings.dateFormat === 'DD/MM/YYYY' ? `${move.date.slice(8, 10)}/${move.date.slice(5, 7)}/${move.date.slice(0, 4)}` : move.date;
    const employee = grouped.get(move.employee) ?? { employeeCode: move.employee, movements: [] };
    employee.movements.push({ incidenceDescription: mapping.description, value, date,
      year: settings.year, periodType: settings.periodType, periodNumber: settings.periodNumber });
    grouped.set(move.employee, employee);
  }
  return buildContpaqiClockDraft({ employeePrefix: settings.employeePrefix, movementPrefix: settings.movementPrefix, employees: [...grouped.values()] });
}
