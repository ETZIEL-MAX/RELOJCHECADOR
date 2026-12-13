import { z } from 'zod';
import { PayFrequencySchema } from './org.js';

const amount = z.number().nonnegative().max(100_000_000);
const fraction = z.number().min(0).max(1);
const days = z.number().int().min(0).max(31);
const key = z.string().trim().min(1).max(40).regex(/^[A-Z0-9_]+$/);
const bracket = z.object({ lower: amount, fixed: amount, rate: fraction });
const tariff = z.array(bracket).min(2).max(40).refine((rows) =>
  rows[0]?.lower === 0.01 && rows[0].fixed === 0 &&
  rows.every((row, index) => index === 0 || (row.lower > rows[index - 1]!.lower && row.rate >= rows[index - 1]!.rate)),
  'La tarifa debe iniciar en 0.01 y estar ordenada por límite inferior');

const contribution = z.object({
  code: key,
  base: z.enum(['SBC', 'UMA', 'EXCESS_UMA', 'STATE_PAYROLL']),
  days: z.enum(['INSURED', 'WORKED', 'HOUSING']),
  excessUma: z.number().min(0).max(25).default(0),
  workerRate: fraction,
  employerRate: fraction,
  employerBands: z.array(z.object({ from: amount, unit: z.enum(['PESOS', 'UMA', 'MIN_WAGE']), rate: fraction })).max(20).default([]),
}).refine((item) => item.base !== 'STATE_PAYROLL' || (!item.workerRate && !item.employerBands.length));

export const FiscalConfigSchema = z.object({
  validFrom: z.iso.date(),
  validTo: z.iso.date(),
  label: z.string().trim().min(3).max(120),
  sources: z.array(z.url({ protocol: /^https$/ })).min(1).max(20),
  isr: z.object({ WEEKLY: tariff, BIWEEKLY: tariff }),
  umaDaily: amount.positive(),
  umaMonthly: amount.positive(),
  minimumDailyWage: amount.positive(),
  sbcCapUma: z.number().positive().max(40),
  subsidy: z.object({ maxMonthlyTaxable: amount, monthlyUmaRate: fraction, divisor: z.number().positive() }),
  overtime: z.object({ exemptionRate: fraction, weeklyUmaCap: z.number().nonnegative() }),
  contributions: z.array(contribution).min(1).max(25)
    .refine((items) => new Set(items.map(({ code }) => code)).size === items.length),
}).refine((table) => table.validFrom <= table.validTo, 'La vigencia del conjunto fiscal no es válida')
  .refine((table) => table.minimumDailyWage <= table.sbcCapUma * table.umaDaily, 'El tope del SBC debe cubrir el salario mínimo configurado');
export type FiscalConfig = z.infer<typeof FiscalConfigSchema>;

export const FiscalTableSchema = z.object({ id: z.uuid(), version: z.number().int().positive(), config: FiscalConfigSchema });
export type FiscalTable = z.infer<typeof FiscalTableSchema>;

const payrollAdjustment = z.object({ code: key, label: z.string().trim().min(1).max(120), amount });
export const FiscalEmployeeInputSchema = z.object({
  employeeId: z.string().min(1),
  registeredSbc: amount.positive().optional(),
  aguinaldoDays: z.number().min(0).max(365),
  vacationDays: z.number().min(0).max(365),
  vacationPremium: fraction,
  integratedDailyAdditional: amount,
  contributionDays: z.object({ INSURED: days, WORKED: days, HOUSING: days }),
  stateTaxBase: amount,
  employerPaysWorkerContributions: z.boolean(),
  withholdIsr: z.boolean(),
  subsidy: z.object({
    paymentDays: days,
    monthlyTaxable: amount,
    alreadyApplied: amount,
  }).nullable(),
  qualifyingOvertime: z.array(z.object({ weekStart: z.iso.date(), paid: amount, priorExempt: amount })).max(6)
    .refine((weeks) => new Set(weeks.map(({ weekStart }) => weekStart)).size === weeks.length),
  holidayExempt: amount,
  perceptions: z.array(payrollAdjustment.extend({ taxExempt: amount }).refine((item) => item.taxExempt <= item.amount)).max(30),
  deductions: z.array(payrollAdjustment).max(30),
});
export type FiscalEmployeeInput = z.infer<typeof FiscalEmployeeInputSchema>;

export const FiscalPreviewRequestSchema = z.object({
  start: z.iso.date(), end: z.iso.date(), paymentDate: z.iso.date(), frequency: PayFrequencySchema,
  employees: z.array(FiscalEmployeeInputSchema).min(1).max(500),
}).refine(({ employees }) => new Set(employees.map(({ employeeId }) => employeeId)).size === employees.length);
export type FiscalPreviewRequest = z.infer<typeof FiscalPreviewRequestSchema>;

export const FiscalLineSchema = z.object({
  employeeId: z.string(), employeeNumber: z.string(), employeeName: z.string(),
  perceptions: z.array(z.object({ code: z.string(), label: z.string(), amount: z.number(), taxExempt: z.number() })),
  deductions: z.array(z.object({ code: z.string(), label: z.string(), amount: z.number() })),
  contributions: z.array(z.object({ code: z.string(), base: z.number(), worker: z.number(), employer: z.number() })),
  gross: z.number(), taxable: z.number(), isr: z.number(), subsidy: z.number(), isrWithheld: z.number(),
  dailySbc: z.number(), workerContributions: z.number(), employerContributions: z.number(),
  totalDeductions: z.number(), net: z.number(), employerCost: z.number(),
});
export type FiscalLine = z.infer<typeof FiscalLineSchema>;

export const FiscalResultSchema = z.object({
  table: FiscalTableSchema, frequency: PayFrequencySchema, paymentDate: z.iso.date(), lines: FiscalLineSchema.array(),
});
export const FiscalConfirmationSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const FiscalPreviewSchema = FiscalResultSchema.extend({ confirmation: FiscalConfirmationSchema });
export type FiscalPreview = z.infer<typeof FiscalPreviewSchema>;
export const FiscalCloseInputSchema = z.object({
  paymentDate: z.iso.date(),
  employees: FiscalPreviewRequestSchema.shape.employees,
  confirmation: FiscalConfirmationSchema,
}).refine(({ employees }) => new Set(employees.map(({ employeeId }) => employeeId)).size === employees.length);
export type FiscalCloseInput = z.infer<typeof FiscalCloseInputSchema>;
export const FiscalCloseSnapshotSchema = z.object({
  result: FiscalResultSchema,
  employees: FiscalPreviewRequestSchema.shape.employees,
});
