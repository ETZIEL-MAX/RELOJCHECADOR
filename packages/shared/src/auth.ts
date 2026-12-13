import { z } from 'zod';
import { RoleSchema } from './roles.js';

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const PublicUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role: RoleSchema,
  companyId: z.string(),
  employeeId: z.string().nullable().optional(),
  passwordChangeRequired: z.boolean().optional(),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const LoginResponseSchema = z.object({
  accessToken: z.string().optional(),
  user: PublicUserSchema,
  recoveryCodes: z.array(z.string()).optional(),
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const MfaChallengeSchema = z.object({
  ticket: z.string(),
  setup: z.object({ secret: z.string(), qr: z.string() }).optional(),
});
export type MfaChallenge = z.infer<typeof MfaChallengeSchema>;
export const LoginOutcomeSchema = z.union([LoginResponseSchema, MfaChallengeSchema]);
export type LoginOutcome = z.infer<typeof LoginOutcomeSchema>;
export const VerifyMfaSchema = z.object({
  ticket: z.string().min(20).max(2500),
  code: z.string().trim().regex(/^(\d{6}|[A-Fa-f0-9]{5}(?:-[A-Fa-f0-9]{5}){3}|[A-Fa-f0-9]{20})$/),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
}).refine(({ currentPassword, newPassword }) => currentPassword !== newPassword);

export const MobileAccountSchema = z.object({
  email: LoginRequestSchema.shape.email,
  temporaryPasswordExpiresAt: z.iso.datetime().nullable(),
});
export type MobileAccount = z.infer<typeof MobileAccountSchema>;

export const IssueMobileAccountSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  reissue: z.boolean(),
});

export const IssuedMobileAccountSchema = MobileAccountSchema.extend({
  temporaryPassword: z.string(),
});
export type IssuedMobileAccount = z.infer<typeof IssuedMobileAccountSchema>;

export const DEVICE_LOCATION_MODES = ['FIXED', 'MOBILE'] as const;
export const DeviceLocationModeSchema = z.enum(DEVICE_LOCATION_MODES);
export type DeviceLocationMode = z.infer<typeof DeviceLocationModeSchema>;

export const DeviceSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  locationMode: DeviceLocationModeSchema.default('FIXED'),
  branchId: z.string().nullable(),
  name: z.string(),
  active: z.boolean(),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
});
export type DeviceDto = z.infer<typeof DeviceSchema>;

export const CreateDeviceSchema = z
  .object({
    locationMode: DeviceLocationModeSchema.default('FIXED'),
    branchId: z.string().min(1).nullable().optional(),
    name: z.string().trim().min(1).max(120),
  })
  .refine((d) => d.locationMode === 'MOBILE' || Boolean(d.branchId), {
    message: 'Un dispositivo fijo requiere sucursal',
    path: ['branchId'],
  });
export type CreateDeviceInput = z.infer<typeof CreateDeviceSchema>;

export const UpdateDeviceSchema = z.object({
  active: z.boolean(),
});
export type UpdateDeviceInput = z.infer<typeof UpdateDeviceSchema>;

export const CreatedDeviceResponseSchema = z.object({
  device: DeviceSchema,
  /** Token en claro (solo se muestra al registrar la tablet). */
  token: z.string().min(32),
});
export type CreatedDeviceResponse = z.infer<typeof CreatedDeviceResponseSchema>;
