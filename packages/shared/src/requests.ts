import { z } from 'zod';
import { PunchTypeSchema } from './attendance.js';

/** Plazo (días) que tiene el trabajador para pedir que se corrija una checada. */
export const CORRECTION_WINDOW_DAYS = 15;

export const REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export const RequestStatusSchema = z.enum(REQUEST_STATUSES);
export type RequestStatus = z.infer<typeof RequestStatusSchema>;

export const CORRECTION_KINDS = ['FORGOT_PUNCH', 'TECH_FAILURE', 'OTHER'] as const;
export const CorrectionKindSchema = z.enum(CORRECTION_KINDS);
export type CorrectionKind = z.infer<typeof CorrectionKindSchema>;
export const correctionKindLabels: Record<CorrectionKind, string> = {
  FORGOT_PUNCH: 'Olvidé checar',
  TECH_FAILURE: 'Falla técnica',
  OTHER: 'Otro motivo',
};

export const LEAVE_KINDS = ['JUSTIFIED_ABSENCE', 'VACATION', 'SICK_LEAVE', 'COMMISSION', 'TECH_FAILURE', 'TELEWORK'] as const;
export const LeaveKindSchema = z.enum(LEAVE_KINDS);
export type LeaveKind = z.infer<typeof LeaveKindSchema>;
export const leaveKindLabels: Record<LeaveKind, string> = {
  JUSTIFIED_ABSENCE: 'Falta justificada',
  VACATION: 'Vacaciones',
  SICK_LEAVE: 'Incapacidad',
  COMMISSION: 'Comisión',
  TECH_FAILURE: 'Falla técnica del día',
  TELEWORK: 'Teletrabajo',
};

export const CreateCorrectionSchema = z.object({
  /** Solo lo manda RH al capturar a nombre de un trabajador. */
  employeeId: z.uuid().optional(),
  at: z.iso.datetime(),
  type: PunchTypeSchema,
  kind: CorrectionKindSchema,
  note: z.string().trim().min(3).max(500),
});
export type CreateCorrectionInput = z.infer<typeof CreateCorrectionSchema>;

export const CorrectionSchema = z.object({
  id: z.string(),
  employeeId: z.string(),
  employeeName: z.string().optional(),
  at: z.string(),
  type: PunchTypeSchema,
  kind: CorrectionKindSchema,
  note: z.string(),
  status: RequestStatusSchema,
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  punchId: z.string().nullable(),
});
export type CorrectionDto = z.infer<typeof CorrectionSchema>;

export const CreateLeaveSchema = z.object({
  employeeId: z.uuid().optional(),
  kind: LeaveKindSchema,
  start: z.iso.date(),
  end: z.iso.date(),
  note: z.string().trim().max(500).optional(),
});
export type CreateLeaveInput = z.infer<typeof CreateLeaveSchema>;

export const LeaveSchema = z.object({
  id: z.string(),
  employeeId: z.string(),
  employeeName: z.string().optional(),
  kind: LeaveKindSchema,
  start: z.string(),
  end: z.string(),
  note: z.string().nullable(),
  status: RequestStatusSchema,
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
});
export type LeaveDto = z.infer<typeof LeaveSchema>;

export const DecisionSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  note: z.string().trim().min(1).max(500),
});
export type DecisionInput = z.infer<typeof DecisionSchema>;
