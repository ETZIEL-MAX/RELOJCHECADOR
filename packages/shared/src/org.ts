import { z } from 'zod';

export const PayFrequencySchema = z.enum(['WEEKLY', 'BIWEEKLY']);
export type PayFrequency = z.infer<typeof PayFrequencySchema>;

export const PayrollOutputModeSchema = z.enum(['CONTPAQI', 'NOI', 'INTERNAL']);
export type PayrollOutputMode = z.infer<typeof PayrollOutputModeSchema>;

export const CompanySettingsSchema = z.object({
  companyId: z.string(),
  defaultPayFrequency: PayFrequencySchema,
  weekStartsOn: z.number().int().min(0).max(6),
  payrollOutputMode: PayrollOutputModeSchema,
  state: z.string().nullable(),
});
export type CompanySettingsDto = z.infer<typeof CompanySettingsSchema>;

export const UpdateCompanySettingsSchema = z.object({
  defaultPayFrequency: PayFrequencySchema.optional(),
  weekStartsOn: z.number().int().min(0).max(6).optional(),
  payrollOutputMode: PayrollOutputModeSchema.optional(),
  state: z.string().trim().max(60).nullable().optional(),
});
export type UpdateCompanySettingsInput = z.infer<typeof UpdateCompanySettingsSchema>;

export const BranchSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  radiusMeters: z.number().int(),
  maxAccuracyMeters: z.number().int(),
  active: z.boolean(),
});
export type BranchDto = z.infer<typeof BranchSchema>;

export const CreateBranchSchema = z.object({
  name: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusMeters: z.number().int().min(10).max(5000).default(100),
  maxAccuracyMeters: z.number().int().min(10).max(1000).default(100),
});
export type CreateBranchInput = z.infer<typeof CreateBranchSchema>;

export const UpdateBranchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  radiusMeters: z.number().int().min(10).max(5000).optional(),
  maxAccuracyMeters: z.number().int().min(10).max(1000).optional(),
  active: z.boolean().optional(),
});
export type UpdateBranchInput = z.infer<typeof UpdateBranchSchema>;

export const EmployeeSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  branchId: z.string(),
  departmentId: z.string().nullable(),
  number: z.string(),
  name: z.string(),
  dailySalary: z.number(),
  payFrequency: PayFrequencySchema.nullable(),
  scheduleId: z.string().nullable(),
  active: z.boolean(),
});
export type EmployeeDto = z.infer<typeof EmployeeSchema>;

export const CreateEmployeeSchema = z.object({
  number: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
  dailySalary: z.number().positive(),
  branchId: z.string().min(1),
  departmentId: z.string().nullable().optional(),
  scheduleId: z.string().nullable().optional(),
  payFrequency: PayFrequencySchema.nullable().optional(),
});
export type CreateEmployeeInput = z.infer<typeof CreateEmployeeSchema>;

export const UpdateEmployeeSchema = CreateEmployeeSchema.partial().extend({
  active: z.boolean().optional(),
});
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeSchema>;
