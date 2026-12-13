import type { EmployeePayrollSummary, FiscalConfig, FiscalEmployeeInput, FiscalLine } from '@relochecador/shared';
export { FISCAL_REFERENCE_2026 } from './reference-2026.js';

const cents = (amount: number) => {
  const scaled = Math.abs(amount) * 100;
  return Math.sign(amount) * Math.round(scaled + scaled * Number.EPSILON);
};
const money = (amount: number) => cents(amount) / 100;
const sumMoney = (values: number[]) => values.reduce((sum, value) => sum + cents(value), 0) / 100;

export function calculateIsr(taxable: number, tariff: FiscalConfig['isr']['WEEKLY']) {
  if (cents(taxable) <= 0) return 0;
  const rate = tariff.findLast(({ lower }) => cents(lower) <= cents(taxable));
  if (!rate) throw new Error('La tarifa de ISR no cubre esta base gravable');
  return money(rate.fixed + (cents(taxable) - cents(rate.lower)) / 100 * rate.rate);
}

export function salaryBase(line: EmployeePayrollSummary, facts: FiscalEmployeeInput, table: FiscalConfig) {
  const integration = 1 + (facts.aguinaldoDays + facts.vacationDays * facts.vacationPremium) / 365;
  const integrated = facts.registeredSbc ?? (line.dailySalary * integration + facts.integratedDailyAdditional);
  return money(Math.min(table.sbcCapUma * table.umaDaily, Math.max(table.minimumDailyWage, integrated)));
}

function calculateSubsidy(isr: number, facts: FiscalEmployeeInput, table: FiscalConfig) {
  const claim = facts.subsidy;
  if (!claim || claim.monthlyTaxable > table.subsidy.maxMonthlyTaxable) return 0;
  const month = money(table.umaMonthly * table.subsidy.monthlyUmaRate);
  return money(Math.max(0, Math.min(isr, month - claim.alreadyApplied, month / table.subsidy.divisor * claim.paymentDays)));
}

function calculateContributions(dailySbc: number, facts: FiscalEmployeeInput, table: FiscalConfig) {
  return table.contributions.map((rule) => {
    const count = facts.contributionDays[rule.days];
    const base = {
      SBC: dailySbc * count,
      UMA: table.umaDaily * count,
      EXCESS_UMA: Math.max(0, dailySbc - rule.excessUma * table.umaDaily) * count,
      STATE_PAYROLL: facts.stateTaxBase,
    }[rule.base];
    const thresholds = { PESOS: 1, UMA: table.umaDaily, MIN_WAGE: table.minimumDailyWage };
    const band = rule.employerBands.reduce<{ lower: number; rate: number } | undefined>((selected, item) => {
      const lower = item.from * thresholds[item.unit];
      return dailySbc >= lower && (!selected || lower > selected.lower) ? { lower, rate: item.rate } : selected;
    }, undefined);
    const worker = money(base * rule.workerRate);
    return {
      code: rule.code, base: money(base), worker: facts.employerPaysWorkerContributions ? 0 : worker,
      employer: money(base * (band?.rate ?? rule.employerRate) + (facts.employerPaysWorkerContributions ? worker : 0)),
    };
  });
}

export function calculateFiscalLine(line: EmployeePayrollSummary, facts: FiscalEmployeeInput, table: FiscalConfig): FiscalLine {
  if (line.employeeId !== facts.employeeId) throw new Error('La ficha fiscal corresponde a otro empleado');
  if (facts.deductions.some(({ code }) => code === 'WORKER_CONTRIBUTIONS')) {
    throw new Error('La clave de cuotas obreras está reservada');
  }
  if (Object.values(facts.contributionDays).some((value) => value > line.totalDays) || (facts.subsidy?.paymentDays ?? 0) > line.totalDays) {
    throw new Error('Los días fiscales superan los días del periodo del empleado');
  }
  const qualifying = sumMoney(facts.qualifyingOvertime.map(({ paid }) => paid));
  if (cents(qualifying) > cents(line.overtimePay) || cents(facts.holidayExempt) > cents(line.holidayExtraPay)) {
    throw new Error('Las percepciones exentas superan los importes de prenómina');
  }
  const overtimeExempt = sumMoney(facts.qualifyingOvertime.map(({ paid, priorExempt }) =>
    Math.min(paid * table.overtime.exemptionRate, Math.max(0, table.umaDaily * table.overtime.weeklyUmaCap - priorExempt))));
  const perceptions = [
    { code: 'BASE_PAY', label: 'Sueldo del periodo', amount: line.basePay, taxExempt: 0 },
    { code: 'OVERTIME', label: 'Horas extra', amount: line.overtimePay, taxExempt: overtimeExempt },
    { code: 'HOLIDAY', label: 'Festivo trabajado', amount: line.holidayExtraPay, taxExempt: facts.holidayExempt },
    ...facts.perceptions.map(({ amount, taxExempt, ...item }) => ({ ...item, amount: money(amount), taxExempt: money(taxExempt) })),
  ].filter(({ amount }) => amount > 0);
  const gross = sumMoney(perceptions.map(({ amount }) => amount));
  const taxable = Math.max(0, sumMoney([
    ...perceptions.map(({ amount, taxExempt }) => amount - taxExempt), -line.absenceDeduction, -line.earlyLeaveDeduction,
  ]));
  if (facts.subsidy && cents(facts.subsidy.monthlyTaxable) < cents(taxable)) {
    throw new Error('El ingreso gravado mensual no puede ser menor al del periodo');
  }
  const isr = facts.withholdIsr ? calculateIsr(taxable, table.isr[line.frequency]) : 0;
  const subsidy = calculateSubsidy(isr, facts, table);
  const isrWithheld = money(isr - subsidy);
  const dailySbc = salaryBase(line, facts, table);
  const contributions = calculateContributions(dailySbc, facts, table);
  const workerContributions = sumMoney(contributions.map(({ worker }) => worker));
  const employerContributions = sumMoney(contributions.map(({ employer }) => employer));
  const deductions = [
    { code: 'ABSENCE', label: 'Faltas y retardos', amount: line.absenceDeduction },
    { code: 'EARLY_LEAVE', label: 'Salida anticipada', amount: line.earlyLeaveDeduction },
    { code: 'ISR', label: 'ISR retenido', amount: isrWithheld },
    { code: 'WORKER_CONTRIBUTIONS', label: 'Cuotas obreras', amount: workerContributions },
    ...facts.deductions.map(({ amount, ...item }) => ({ ...item, amount: money(amount) })),
  ].filter(({ amount }) => amount > 0);
  const totalDeductions = sumMoney(deductions.map(({ amount }) => amount));
  return {
    employeeId: line.employeeId, employeeName: line.employeeName, employeeNumber: line.employeeNumber,
    perceptions, deductions, contributions, gross, taxable, isr, subsidy, isrWithheld, dailySbc,
    workerContributions, employerContributions, totalDeductions, net: money(gross - totalDeductions),
    employerCost: money(gross - line.absenceDeduction - line.earlyLeaveDeduction + employerContributions),
  };
}
