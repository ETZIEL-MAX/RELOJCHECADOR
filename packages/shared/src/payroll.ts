import { z } from 'zod';
import { PayFrequencySchema, PayrollOutputModeSchema } from './org.js';
import { ExportTemplateSchema } from './payroll-export.js';
import { FiscalCloseSnapshotSchema } from './fiscal.js';
import { BankLayoutSchema } from './bank-export.js';
import { AccountingLayoutSchema } from './payroll-accounting.js';

export const EARLY_LEAVE_MODES = ['PROPORTIONAL', 'INCIDENT_ONLY', 'NONE'] as const;
export const EarlyLeaveModeSchema = z.enum(EARLY_LEAVE_MODES);
export type EarlyLeaveMode = z.infer<typeof EarlyLeaveModeSchema>;

export const INCIDENT_KINDS = [
  'LATE',
  'ABSENCE',
  'EARLY_LEAVE',
  'MISSING_PUNCH',
  'BREAK_EXCEEDED',
  'MISSING_BREAK_PUNCH',
  'OVERTIME',
] as const;
export const IncidentKindSchema = z.enum(INCIDENT_KINDS);
export type IncidentKind = z.infer<typeof IncidentKindSchema>;

export const ATTENDANCE_CODES = ['A', 'R', 'F', 'D', 'J', 'FT', 'OM'] as const;
export const AttendanceCodeSchema = z.enum(ATTENDANCE_CODES);
export type AttendanceCode = z.infer<typeof AttendanceCodeSchema>;

export const PayrollRuleSetInputSchema = z.object({
  toleranceMin: z.number().int().min(0).max(120).default(10),
  lateFromMin: z.number().int().min(1).max(180).default(11),
  severeLateMin: z.number().int().min(1).max(360).default(30),
  latesPerAbsence: z.number().int().min(1).max(20).default(3),
  absenceDeductsSeventhDay: z.boolean().default(true),
  missingPunchIsAbsence: z.boolean().default(false),
  earlyLeaveMode: EarlyLeaveModeSchema.default('PROPORTIONAL'),
  requireBreakPunches: z.boolean().default(false),
  breakToleranceMin: z.number().int().min(0).max(120).default(10),
  breakExceededMode: EarlyLeaveModeSchema.default('INCIDENT_ONLY'),
  overtimeDoubleHours: z.number().min(0).max(48).default(9),
  holidayMultiplier: z.number().min(1).max(5).default(3),
});
export type PayrollRuleSetInput = z.infer<typeof PayrollRuleSetInputSchema>;

export const PayrollRuleSetSchema = PayrollRuleSetInputSchema.extend({
  id: z.string(),
  companyId: z.string(),
  version: z.number().int(),
  validFrom: z.string(),
});
export type PayrollRuleSetDto = z.infer<typeof PayrollRuleSetSchema>;

export const IncidentSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  employeeId: z.string(),
  employeeNumber: z.string().optional(),
  employeeName: z.string().optional(),
  date: z.string(),
  kind: IncidentKindSchema,
  minutes: z.number().int(),
  justified: z.boolean(),
  justificationNote: z.string().nullable(),
  approvedBy: z.string().nullable(),
  reviewedAt: z.string().nullable().optional(),
});
export type IncidentDto = z.infer<typeof IncidentSchema>;

export const JustifyIncidentSchema = z.object({
  justified: z.boolean(),
  justificationNote: z.string().trim().max(500).nullable().optional(),
});
export type JustifyIncidentInput = z.infer<typeof JustifyIncidentSchema>;

export const PeriodRangeQuerySchema = z.object({
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type PeriodRangeQuery = z.infer<typeof PeriodRangeQuerySchema>;

export const EmployeePayrollSummarySchema = z.object({
  employeeId: z.string(),
  employeeNumber: z.string(),
  employeeName: z.string(),
  dailySalary: z.number(),
  frequency: PayFrequencySchema,
  totalDays: z.number().int(),
  paidDays: z.number(),
  absences: z.number().int(),
  lates: z.number().int(),
  absencesFromLates: z.number().int(),
  effectiveAbsences: z.number().int(),
  seventhDayDeductionDays: z.number(),
  absenceDeduction: z.number(),
  earlyLeaveMinutes: z.number().int(),
  earlyLeaveDeduction: z.number(),
  breakExceededMinutes: z.number().int().default(0),
  breakDeduction: z.number().default(0),
  overtimeDoubleHours: z.number(),
  overtimeTripleHours: z.number(),
  overtimePay: z.number(),
  holidayWorkedDays: z.number().int(),
  holidayExtraPay: z.number(),
  basePay: z.number(),
  netVariablePay: z.number(),
  dayCodes: z.record(z.string(), AttendanceCodeSchema),
});
export type EmployeePayrollSummary = z.infer<typeof EmployeePayrollSummarySchema>;

export const PayrollPreviewResponseSchema = z.object({
  start: z.string(),
  end: z.string(),
  dates: z.array(z.string()),
  rules: PayrollRuleSetSchema,
  lines: z.array(EmployeePayrollSummarySchema),
  pendingIncidentCount: z.number().int().nonnegative().optional(),
});
export type PayrollPreviewResponse = z.infer<typeof PayrollPreviewResponseSchema>;

export const PayPeriodSchema = z.object({
  id: z.uuid(),
  frequency: PayFrequencySchema,
  start: z.iso.date(),
  end: z.iso.date(),
  status: z.enum(['OPEN', 'CLOSED']),
  ruleSetVersion: z.number().int(),
  closedAt: z.iso.datetime().nullable(),
  outputMode: PayrollOutputModeSchema.nullable(),
  hasFiscal: z.boolean().default(false),
  hasBankLayout: z.boolean().default(false),
  hasAccounting: z.boolean().default(false),
});
export type PayPeriodDto = z.infer<typeof PayPeriodSchema>;

export const PayrollPeriodSnapshotSchema = z.object({
  companyName: z.string(),
  outputMode: PayrollOutputModeSchema,
  preview: PayrollPreviewResponseSchema,
  incidents: IncidentSchema.array(),
  exportTemplate: ExportTemplateSchema.optional(),
  fiscal: FiscalCloseSnapshotSchema.optional(),
  bankLayout: BankLayoutSchema.optional(),
  accounting: AccountingLayoutSchema.optional(),
});
export type PayrollPeriodSnapshot = z.infer<typeof PayrollPeriodSnapshotSchema>;
