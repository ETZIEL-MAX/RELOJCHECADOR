import { z } from 'zod';
import { FaceProofSchema, OfflineFaceProofSchema } from './biometrics.js';

export const PUNCH_TYPES = ['IN', 'OUT', 'BREAK_IN', 'BREAK_OUT', 'VISIT_IN', 'VISIT_OUT'] as const;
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
  /** Identificador admitido por el acceso anterior al checador facial. */
  employeeNumber: z.string().trim().min(1).max(30).optional(),
  automatic: z.literal(true).optional(),
  clientSiteId: z.string().min(1).optional(),
  note: z.string().trim().max(300).optional(),
  offlineCapturedAt: z.iso.datetime().optional(),
  offlineId: z.uuid().optional(),
  faceProof: FaceProofSchema.optional(),
  offlineFaceProof: OfflineFaceProofSchema.optional(),
  /** PIN (el número de empleado) de quien RH dejó checar sin cara. */
  pin: z.string().trim().min(1).max(30).optional(),
}).refine((punch) => !(punch.offlineCapturedAt && punch.faceProof)
  && (!punch.offlineFaceProof || Boolean(punch.offlineId && punch.offlineCapturedAt))
  && (!punch.automatic || !punch.employeeNumber)
  && (!punch.pin || !(punch.faceProof || punch.offlineFaceProof || punch.offlineCapturedAt || punch.employeeNumber)));
export type CreatePunchRequest = z.infer<typeof CreatePunchRequestSchema>;

/** Checada identificada en el dispositivo sin conexión; no incluye fotos ni evidencia biométrica. */
export const OfflineLocalPunchSchema = z.object({
  offlineId: z.uuid(), employeeId: z.uuid(), type: z.enum(['IN', 'OUT']), capturedAt: z.iso.datetime(),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().nonnegative() }).strict().nullable(),
}).strict();
export type OfflineLocalPunch = z.infer<typeof OfflineLocalPunchSchema>;

export const PunchSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  employeeId: z.string(),
  employeeNumber: z.string().optional(),
  employeeName: z.string().optional(),
  branchId: z.string(),
  branchName: z.string().optional(),
  clientSiteId: z.string().nullable().optional(),
  clientSiteName: z.string().optional(),
  note: z.string().nullable().optional(),
  offlineCapturedAt: z.string().nullable().optional(),
  type: PunchTypeSchema,
  at: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  accuracy: z.number().nullable(),
  distanceM: z.number().nullable(),
  faceScore: z.number().nullable().optional(),
  livenessScore: z.number().nullable().optional(),
  hasReviewPhoto: z.boolean().optional(),
  status: PunchStatusSchema,
  reason: z.string().nullable(),
  deviceId: z.string().nullable(),
  /** Cómo se identificó: FACE, PIN o GPS. */
  method: z.string().optional(),
});
export type PunchDto = z.infer<typeof PunchSchema>;

export const OfflineLocalReceiptSchema = z.object({ eventId: z.uuid(), punch: PunchSchema });
export type OfflineLocalReceipt = z.infer<typeof OfflineLocalReceiptSchema>;

export const PunchEvidenceSchema = z.object({
  punchId: z.string(),
  employeeId: z.string(),
  status: PunchStatusSchema,
  reason: z.string().nullable(),
  distanceM: z.number().nullable(),
  faceScore: z.number().nullable(),
  livenessScore: z.number().nullable(),
  referencePhoto: z.string().nullable(),
  reviewPhoto: z.string().nullable(),
});
export type PunchEvidenceDto = z.infer<typeof PunchEvidenceSchema>;

export function suggestNextPunchType(
  punches: ReadonlyArray<{ type: PunchType; status: PunchStatus }>,
): PunchType {
  const valid = punches.filter((p) => p.status !== 'REJECTED');
  const last = valid.at(-1);
  if (!last) return 'IN';
  switch (last.type) {
    case 'IN':
    case 'BREAK_IN':
    case 'VISIT_OUT':
      return 'OUT';
    case 'BREAK_OUT':
      return 'BREAK_IN';
    case 'VISIT_IN':
      return 'VISIT_OUT';
    case 'OUT':
      return 'IN';
  }
}

export const TodayPunchesResponseSchema = z.object({
  date: z.string(),
  suggestedType: PunchTypeSchema,
  punches: PunchSchema.array(),
});
export type TodayPunchesResponse = z.infer<typeof TodayPunchesResponseSchema>;

export const PrivacyConsentPurposeSchema = z.enum(['GEOLOCATION', 'BIOMETRY']);
export type PrivacyConsentPurpose = z.infer<typeof PrivacyConsentPurposeSchema>;

export const PrivacyConsentSchema = z.object({
  purpose: PrivacyConsentPurposeSchema,
  acceptedAt: z.iso.datetime(),
});
export type PrivacyConsentDto = z.infer<typeof PrivacyConsentSchema>;

export const AcceptPrivacyConsentSchema = z.object({
  purposes: z.array(PrivacyConsentPurposeSchema).min(1),
});
export type AcceptPrivacyConsentInput = z.infer<typeof AcceptPrivacyConsentSchema>;

export const AttendanceStatusSchema = z.enum([
  'ON_TIME', 'LATE', 'ABSENT', 'INCOMPLETE', 'NOT_CHECKED', 'JUSTIFIED', 'REST', 'HOLIDAY', 'UPCOMING', 'NOT_HIRED',
]);
export type AttendanceStatus = z.infer<typeof AttendanceStatusSchema>;

export const AttendanceDaySchema = z.object({
  date: z.string(), status: AttendanceStatusSchema, firstIn: z.string().nullable(), lastOut: z.string().nullable(),
  lateMin: z.number(), review: z.boolean(),
});
export type AttendanceDayDto = z.infer<typeof AttendanceDaySchema>;

export const AttendanceReportSchema = z.object({
  start: z.string(), end: z.string(), today: z.string(), weekStartsOn: z.number(), dates: z.array(z.string()),
  branches: z.array(z.object({ id: z.string(), name: z.string() })),
  employees: z.array(z.object({
    id: z.string(), number: z.string(), name: z.string(), branchId: z.string(), days: z.array(AttendanceDaySchema),
  })),
});
export type AttendanceReportDto = z.infer<typeof AttendanceReportSchema>;
