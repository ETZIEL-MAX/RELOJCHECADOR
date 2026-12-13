import { z } from 'zod';
import { FaceProofSchema } from './biometrics.js';

export const PUNCH_TYPES = ['IN', 'OUT', 'BREAK_IN', 'BREAK_OUT'] as const;
export const PunchTypeSchema = z.enum(PUNCH_TYPES);
export type PunchType = z.infer<typeof PunchTypeSchema>;

export const PUNCH_STATUSES = ['OK', 'REJECTED', 'REVIEW'] as const;
export const PunchStatusSchema = z.enum(PUNCH_STATUSES);
export type PunchStatus = z.infer<typeof PunchStatusSchema>;

export const CreatePunchRequestSchema = z.object({
  type: PunchTypeSchema,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative(),
  /** Requerido en modo tablet/kiosco (header x-device-token) o cuando RH simula/registra. */
  employeeNumber: z.string().trim().min(1).max(30).optional(),
  faceProof: FaceProofSchema.optional(),
});
export type CreatePunchRequest = z.infer<typeof CreatePunchRequestSchema>;

export const PunchSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  employeeId: z.string(),
  employeeNumber: z.string().optional(),
  employeeName: z.string().optional(),
  branchId: z.string(),
  branchName: z.string().optional(),
  type: PunchTypeSchema,
  at: z.string(),
  lat: z.number(),
  lng: z.number(),
  accuracy: z.number(),
  distanceM: z.number(),
  status: PunchStatusSchema,
  reason: z.string().nullable(),
  deviceId: z.string().nullable(),
});
export type PunchDto = z.infer<typeof PunchSchema>;
