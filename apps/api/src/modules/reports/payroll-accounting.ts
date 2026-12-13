import type { AccountingLayoutInput, PayrollPeriodSnapshot } from '@relochecador/shared';

type FiscalResult = NonNullable<PayrollPeriodSnapshot['fiscal']>['result'];
type Posting = { account: string; employeeNumber: string; employeeName: string; concept: string; debit: number; credit: number };

const cents = (value: number) => Math.round(value * 100);
const netKey = 'NET_PAYABLE';
const workerKey = 'WORKER_CONTRIBUTIONS';

export function payrollPostings(fiscal: FiscalResult, layout: AccountingLayoutInput) {
  const perceptions = new Map(layout.perceptions.map(({ code, account }) => [code, account]));
  const deductions = new Map(layout.deductions.map(({ code, account }) => [code, account]));
  const contributionAccounts = new Map(layout.contributions.map((item) => [item.code, item]));
  const missing = new Set<string>();
  const postings: Posting[] = [];
  for (const line of fiscal.lines) {
    const first = postings.length;
    const post = (account: string | undefined, concept: string, value: number, side: 'debit' | 'credit') => {
      if (!value) return;
      if (!account) {
        missing.add(concept);
        return;
      }
      postings.push({
        account, employeeNumber: line.employeeNumber, employeeName: line.employeeName, concept,
        debit: side === 'debit' ? value : 0, credit: side === 'credit' ? value : 0,
      });
    };
    for (const item of line.perceptions) {
      post(perceptions.get(item.code), `Percepción ${item.code}`, cents(item.amount), 'debit');
    }
    for (const item of line.deductions) {
      // Las cuotas del trabajador se abonan por rama, no otra vez por el total de deducciones.
      if (item.code !== workerKey) post(deductions.get(item.code), `Deducción ${item.code}`, cents(item.amount), 'credit');
    }
    post(layout.netPayableAccount, netKey, cents(line.net), 'credit');
    for (const item of line.contributions) {
      const mapping = contributionAccounts.get(item.code);
      const worker = cents(item.worker);
      const employer = cents(item.employer);
      post(mapping?.expenseAccount, `Gasto patronal ${item.code}`, employer, 'debit');
      post(mapping?.payableAccount, `Cuota patronal por pagar ${item.code}`, employer, 'credit');
      post(mapping?.payableAccount, `Cuota obrera por pagar ${item.code}`, worker, 'credit');
    }
    const balance = postings.slice(first).reduce((total, row) => total + row.debit - row.credit, 0);
    if (!missing.size && balance) throw new Error(`La póliza del empleado ${line.employeeNumber} no cuadra`);
  }
  if (missing.size) {
    const labels = [...missing];
    throw new Error(`Faltan cuentas contables: ${labels.slice(0, 12).join(', ')}${labels.length > 12 ? ` y ${labels.length - 12} más` : ''}`);
  }
  return postings.map((row) => ({ ...row, debit: row.debit / 100, credit: row.credit / 100 }));
}
