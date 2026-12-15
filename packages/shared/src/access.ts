import { z } from 'zod';

/** Claves de acceso que genera RH: una por empleado (su teléfono) o una por sucursal (su tablet fija). */
export const AccessKeyKindSchema = z.enum(['EMPLOYEE', 'BRANCH']);
export type AccessKeyKind = z.infer<typeof AccessKeyKindSchema>;

export const IssueAccessKeySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('EMPLOYEE'), employeeId: z.uuid(), /** Pedir un PIN de 6 dígitos al abrir el enlace. */ withPin: z.boolean().optional() }),
  z.object({ kind: z.literal('BRANCH'), branchId: z.uuid() }),
]);

export const AccessKeySchema = z.object({
  id: z.uuid(),
  kind: AccessKeyKindSchema,
  label: z.string(),
  employeeId: z.uuid().nullable(),
  branchId: z.uuid().nullable(),
  /** Ya se usó en un equipo. */
  linked: z.boolean(),
  linkedAt: z.string().nullable(),
  /** Fecha en que vence si nadie lo usa (null una vez ligado a un equipo). */
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AccessKey = z.infer<typeof AccessKeySchema>;

/** La clave solo se muestra al crearla. */
export const IssuedAccessKeySchema = AccessKeySchema.extend({ key: z.string(), /** PIN de 6 dígitos, también solo al crearla (null si no se pidió). */ pin: z.string().nullable() });
export type IssuedAccessKey = z.infer<typeof IssuedAccessKeySchema>;

export const RedeemAccessKeySchema = z.object({
  key: z.string().min(8).max(40),
  /** Identificador estable del equipo (lo genera la app una sola vez). */
  deviceId: z.string().min(8).max(64),
  /** Solo si RH pidió PIN para este enlace. */
  pin: z.string().regex(/^\d{6}$/).optional(),
});

export const RedeemedAccessSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('EMPLOYEE'), user: z.object({ id: z.string(), name: z.string(), email: z.string(), role: z.string(), companyId: z.string() }) }),
  z.object({ kind: z.literal('BRANCH'), deviceToken: z.string(), branch: z.object({ id: z.string(), name: z.string() }) }),
]);
export type RedeemedAccess = z.infer<typeof RedeemedAccessSchema>;
