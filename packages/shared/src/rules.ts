import { z } from 'zod';

/** Reglamento interno de la empresa: RH lo sube y cada empleado confirma que lo leyó. */
export const RulesSchema = z.object({
  version: z.number().int().positive(),
  text: z.string(),
  hasPdf: z.boolean(),
  updatedAt: z.iso.datetime(),
  /** Solo para empleados: si ya aceptó esta versión. RH recibe null. */
  accepted: z.boolean().nullable(),
});
export type RulesDto = z.infer<typeof RulesSchema>;

/** Texto (hasta 40 000 caracteres) y/o PDF en base64 (hasta unos 5 MB). */
export const UpdateRulesSchema = z.object({
  text: z.string().max(40_000).default(''),
  pdf: z.string().max(7_000_000).optional(),
  removePdf: z.boolean().optional(),
}).refine((value) => value.text.trim().length > 0 || value.pdf !== undefined, 'Escribe el reglamento o sube un PDF');
export type UpdateRulesInput = z.infer<typeof UpdateRulesSchema>;

export const RulesAcceptanceRowSchema = z.object({
  employeeId: z.uuid(),
  number: z.string(),
  name: z.string(),
  accepted: z.boolean(),
  acceptedAt: z.iso.datetime().nullable(),
});
export const RulesAcceptancesSchema = z.object({
  version: z.number().int().positive(),
  employees: z.array(RulesAcceptanceRowSchema),
});
export type RulesAcceptancesDto = z.infer<typeof RulesAcceptancesSchema>;
