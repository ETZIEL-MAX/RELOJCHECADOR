import { z } from 'zod';

const capture = z.base64().min(24).max(240_000);
export const FaceChallengeRequestSchema = z.object({
  employeeNumber: z.string().trim().min(1).max(30).optional(),
});
export const FaceChallengeSchema = z.object({
  id: z.uuid(),
  turn: z.enum(['LEFT', 'RIGHT']),
  expiresAt: z.iso.datetime(),
});
export type FaceChallenge = z.infer<typeof FaceChallengeSchema>;
export const FaceProofSchema = z.object({
  challengeId: z.uuid(),
  frames: z.tuple([capture, capture, capture]),
});
export const OfflineFaceProofSchema = FaceProofSchema.pick({ frames: true }).extend({
  turn: z.enum(['LEFT', 'RIGHT']),
});
export type FaceProof = z.infer<typeof FaceProofSchema>;

const faceEnrollmentConsent = z.object({
  noticeVersion: z.string().trim().min(1).max(80),
  consentConfirmed: z.literal(true),
});
export const FaceEnrollmentSchema = z.union([
  faceEnrollmentConsent.extend({ photos: z.array(capture).min(3).max(5) }).strict(),
  faceEnrollmentConsent.extend({ photo: capture }).strict(),
]);
export type FaceEnrollment = z.infer<typeof FaceEnrollmentSchema>;
export const FaceEnrollmentStatusSchema = z.object({
  enrolledAt: z.iso.datetime(),
  noticeVersion: z.string(),
});
export type FaceEnrollmentStatus = z.infer<typeof FaceEnrollmentStatusSchema>;
