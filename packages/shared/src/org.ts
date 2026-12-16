import { z } from 'zod';

export const PayFrequencySchema = z.enum(['WEEKLY', 'BIWEEKLY']);
export type PayFrequency = z.infer<typeof PayFrequencySchema>;

export const PayrollOutputModeSchema = z.enum(['CONTPAQI', 'NOI', 'INTERNAL']);
export type PayrollOutputMode = z.infer<typeof PayrollOutputModeSchema>;

export const WORK_MODES = ['FIXED_BRANCH', 'MULTI_BRANCH', 'FIELD_SALES'] as const;
export const WorkModeSchema = z.enum(WORK_MODES);
export type WorkMode = z.infer<typeof WorkModeSchema>;

export const OptionalModulesSchema = z.object({
  fieldVisits: z.boolean().default(false),
  offlineQueue: z.boolean().default(false),
  fakeGpsHeuristics: z.boolean().default(true),
  flexibleSchedules: z.boolean().default(false),
});
export type OptionalModulesDto = z.infer<typeof OptionalModulesSchema>;

export const CompanySettingsSchema = z.object({
  companyId: z.string(),
  defaultPayFrequency: PayFrequencySchema,
  weekStartsOn: z.number().int().min(0).max(6),
  payrollOutputMode: PayrollOutputModeSchema,
  state: z.string().nullable(),
  optionalModules: OptionalModulesSchema.default({
    fieldVisits: false,
    offlineQueue: false,
    fakeGpsHeuristics: true,
    flexibleSchedules: false,
  }),
});
export type CompanySettingsDto = z.infer<typeof CompanySettingsSchema>;

export const UpdateCompanySettingsSchema = z.object({
  defaultPayFrequency: PayFrequencySchema.optional(),
  weekStartsOn: z.number().int().min(0).max(6).optional(),
  payrollOutputMode: PayrollOutputModeSchema.optional(),
  state: z.string().trim().max(60).nullable().optional(),
  optionalModules: OptionalModulesSchema.partial().optional(),
});
export type UpdateCompanySettingsInput = z.infer<typeof UpdateCompanySettingsSchema>;

export const RfcSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/, 'RFC inválido');

export const CurpSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}\d{6}[HMX][A-Z]{2}[A-Z]{3}[A-Z0-9]\d$/, 'CURP inválida');

export const NssSchema = z.string().trim().regex(/^\d{11}$/, 'El NSS tiene 11 dígitos');

export const CompanyProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  rfc: z.string().nullable(),
  legalName: z.string().nullable().default(null),
  employerRegistration: z.string().nullable().default(null),
  timezone: z.string(),
  state: z.string().nullable(),
  weekStartsOn: z.number().int().min(0).max(6),
});
export type CompanyProfileDto = z.infer<typeof CompanyProfileSchema>;

export const UpdateCompanyProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  rfc: RfcSchema.nullable().optional(),
  legalName: z.string().trim().max(160).nullable().optional(),
  employerRegistration: z.string().trim().max(30).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  state: z.string().trim().max(60).nullable().optional(),
  weekStartsOn: z.number().int().min(0).max(6).optional(),
});
export type UpdateCompanyProfileInput = z.infer<typeof UpdateCompanyProfileSchema>;

export const ClientSiteSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  name: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  radiusMeters: z.number().int(),
  active: z.boolean(),
});
export type ClientSiteDto = z.infer<typeof ClientSiteSchema>;

export const CreateClientSiteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  radiusMeters: z.number().int().min(10).max(5000).default(150),
});
export type CreateClientSiteInput = z.infer<typeof CreateClientSiteSchema>;

export const UpdateClientSiteSchema = CreateClientSiteSchema.partial().extend({
  active: z.boolean().optional(),
});
export type UpdateClientSiteInput = z.infer<typeof UpdateClientSiteSchema>;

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
  /** Sin geolocalización: la sucursal solo lleva nombre; estos valores no se usan. */
  lat: z.number().min(-90).max(90).default(0),
  lng: z.number().min(-180).max(180).default(0),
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
  workMode: WorkModeSchema.default('FIXED_BRANCH'),
  allowedBranchIds: z.array(z.string()).default([]),
  number: z.string(),
  name: z.string(),
  dailySalary: z.number(),
  payFrequency: PayFrequencySchema.nullable(),
  scheduleId: z.string().nullable(),
  active: z.boolean(),
  /** Checa con PIN (su número de empleado) en vez de con la cara. */
  pinEnabled: z.boolean().default(false),
  curp: z.string().nullable().default(null),
  nss: z.string().nullable().default(null),
  jobTitle: z.string().nullable().default(null),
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
  workMode: WorkModeSchema.default('FIXED_BRANCH'),
  allowedBranchIds: z.array(z.string().min(1)).default([]),
  pinEnabled: z.boolean().optional(),
  curp: CurpSchema.nullable().optional(),
  nss: NssSchema.nullable().optional(),
  jobTitle: z.string().trim().max(80).nullable().optional(),
});
export type CreateEmployeeInput = z.infer<typeof CreateEmployeeSchema>;

export const UpdateEmployeeSchema = CreateEmployeeSchema.partial().extend({
  active: z.boolean().optional(),
});
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeSchema>;
