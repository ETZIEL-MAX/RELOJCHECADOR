import type { BankDestination, BankLayoutInput, PayrollPeriodSnapshot } from '@relochecador/shared';

type FiscalResult = NonNullable<PayrollPeriodSnapshot['fiscal']>['result'];

export function buildBankCsv(fiscal: FiscalResult, layout: BankLayoutInput, destinations: BankDestination[]) {
  const payable = fiscal.lines.filter(({ net }) => net > 0);
  if (!payable.length) throw new Error('No hay importes positivos para dispersar');
  const byEmployee = new Map(destinations.map((destination) => [destination.employeeNumber, destination]));
  if (byEmployee.size !== payable.length || payable.some(({ employeeNumber }) => !byEmployee.has(employeeNumber))) {
    throw new Error('Incluye exactamente una cuenta por cada empleado con importe positivo');
  }
  const csv = (values: string[]) => values.map((value) => {
    if (/^\s*[=+@-]/.test(value) || /[\r\n\t]/.test(value)) throw new Error('Un campo contiene caracteres no permitidos en la dispersión');
    return value.includes(layout.delimiter) || value.includes('"') ? `"${value.replaceAll('"', '""')}"` : value;
  }).join(layout.delimiter);

  const output = layout.header ? [csv(layout.columns.map(({ header }) => header))] : [];
  const date = layout.dateFormat === 'COMPACT' ? fiscal.paymentDate.replaceAll('-', '') : fiscal.paymentDate;
  for (const line of payable) {
    const account = byEmployee.get(line.employeeNumber)!;
    const values = {
      CLABE: account.clabe,
      NET: layout.amountFormat === 'CENTS' ? String(Math.round(line.net * 100)) : line.net.toFixed(2),
      EMPLOYEE: line.employeeNumber,
      NAME: line.employeeName,
      PAYMENT_DATE: date,
      REFERENCE: account.reference ?? '',
    };
    output.push(csv(layout.columns.map(({ field, value }) => field === 'CONSTANT' ? value ?? '' : values[field])));
  }
  return Buffer.from(`${layout.utf8Bom ? '\uFEFF' : ''}${output.join('\r\n')}\r\n`, 'utf8');
}
