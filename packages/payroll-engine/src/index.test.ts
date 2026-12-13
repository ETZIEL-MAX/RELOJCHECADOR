import { describe, expect, it } from 'vitest';
import type { EmployeePayrollSummary, FiscalConfig, FiscalEmployeeInput } from '@relochecador/shared';
import { calculateFiscalLine, calculateIsr, FISCAL_REFERENCE_2026 } from './index.js';

const line: EmployeePayrollSummary = {
  employeeId: 'employee', employeeNumber: '0001', employeeName: 'Prueba', dailySalary: 400, frequency: 'WEEKLY',
  totalDays: 7, paidDays: 6, absences: 1, lates: 0, absencesFromLates: 0, effectiveAbsences: 1,
  seventhDayDeductionDays: 0, absenceDeduction: 400, earlyLeaveMinutes: 0, earlyLeaveDeduction: 0,
  breakExceededMinutes: 0, breakDeduction: 0,
  overtimeDoubleHours: 4, overtimeTripleHours: 0, overtimePay: 400,
  holidayWorkedDays: 0, holidayExtraPay: 0, basePay: 2800, netVariablePay: 2800, dayCodes: {},
};
const inputs: FiscalEmployeeInput = {
  employeeId: line.employeeId, registeredSbc: 500, aguinaldoDays: 15, vacationDays: 12, vacationPremium: 0.25,
  integratedDailyAdditional: 0, contributionDays: { INSURED: 7, WORKED: 6, HOUSING: 7 }, stateTaxBase: 2500,
  employerPaysWorkerContributions: false, withholdIsr: true,
  subsidy: { monthlyTaxable: 5000, alreadyApplied: 250, paymentDays: 7 },
  qualifyingOvertime: [{ weekStart: '2026-09-07', paid: 400, priorExempt: 50 }], holidayExempt: 0,
  perceptions: [{ code: 'BONUS', label: 'Bono', amount: 100, taxExempt: 0 }],
  deductions: [{ code: 'LOAN', label: 'Préstamo', amount: 50 }],
};
const lower = { lower: 0.01, fixed: 0, rate: 0.1 };
const fiscal: FiscalConfig = {
  label: 'Datos sintéticos', sources: ['https://example.com/fixture'], validFrom: '2026-01-01', validTo: '2026-12-31',
  isr: { WEEKLY: [lower, { lower: 5000.01, fixed: 500, rate: 0.2 }], BIWEEKLY: [lower, { lower: 10000.01, fixed: 1000, rate: 0.2 }] },
  umaDaily: 100, umaMonthly: 3000, minimumDailyWage: 300, sbcCapUma: 25,
  subsidy: { maxMonthlyTaxable: 9000, monthlyUmaRate: 0.1, divisor: 30 },
  overtime: { exemptionRate: 0.5, weeklyUmaCap: 2 },
  contributions: [
    { code: 'SOCIAL', base: 'SBC', days: 'WORKED', excessUma: 0, workerRate: 0.02, employerRate: 0.06, employerBands: [] },
    { code: 'EXCESS', base: 'EXCESS_UMA', days: 'INSURED', excessUma: 3, workerRate: 0.01, employerRate: 0.02, employerBands: [] },
    { code: 'STATE', base: 'STATE_PAYROLL', days: 'WORKED', excessUma: 0, workerRate: 0, employerRate: 0.03, employerBands: [] },
  ],
};

describe('cálculo fiscal del periodo', () => {
  it('selecciona los límites semanales y quincenales de las tarifas publicadas', () => {
    expect(calculateIsr(0, fiscal.isr.WEEKLY)).toBe(0);
    const { WEEKLY, BIWEEKLY } = FISCAL_REFERENCE_2026[1]!.isr;
    expect(calculateIsr(1650.68, WEEKLY)).toBe(96.95);
    expect(calculateIsr(3537.16, BIWEEKLY)).toBe(207.75);
    expect(calculateIsr(1700, WEEKLY)).toBe(102.32);
  });

  it('concilia cuentas, topes y retenciones con datos controlados', () => {
    const result = calculateFiscalLine(line, inputs, fiscal);
    expect(result).toMatchObject({
      gross: 3300, taxable: 2750, isr: 275, subsidy: 50, isrWithheld: 225, dailySbc: 500,
      workerContributions: 74, employerContributions: 283, totalDeductions: 749, net: 2551, employerCost: 3183,
    });
    expect(result.perceptions.find(({ code }) => code === 'OVERTIME')?.taxExempt).toBe(150);
    expect(result.contributions.find(({ code }) => code === 'EXCESS')).toEqual({ code: 'EXCESS', base: 1400, worker: 14, employer: 28 });
  });

  it('acota el SBC y traslada las cuotas obreras cuando corresponden al patrón', () => {
    const result = calculateFiscalLine(line, {
      ...inputs, registeredSbc: 3000, employerPaysWorkerContributions: true, subsidy: null,
    }, fiscal);
    expect(result.dailySbc).toBe(2500);
    expect(result.workerContributions).toBe(0);
    expect(result.contributions[0]).toEqual({ code: 'SOCIAL', base: 15000, worker: 0, employer: 1200 });
  });

  it('rechaza más días cotizados o tiempo extra elegible del registrado', () => {
    expect(() => calculateFiscalLine(line, { ...inputs, contributionDays: { INSURED: 8, WORKED: 7, HOUSING: 7 } }, fiscal)).toThrow('días fiscales');
    expect(() => calculateFiscalLine(line, { ...inputs, qualifyingOvertime: [{ weekStart: '2026-09-07', paid: 401, priorExempt: 0 }] }, fiscal))
      .toThrow('superan los importes');
  });
});
