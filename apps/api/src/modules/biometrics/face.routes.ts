import { FaceEnrollmentSchema, FaceEnrollmentStatusSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { assessEnrollment, defaultFacePolicy, faceModel, normalizeEmbedding } from './face-policy.js';
import type { FaceVault } from './face-vault.js';
import type { FaceAnalyzer } from './human-analyzer.js';

export interface Biometrics {
  analyzer: FaceAnalyzer;
  vault: FaceVault;
}

const employeeParams = z.object({ id: z.uuid() });
const status = (row: { enrolledAt: Date; noticeVersion: string }) => ({
  enrolledAt: row.enrolledAt.toISOString(), noticeVersion: row.noticeVersion,
});

export const faceRoutes: FastifyPluginAsyncZod<{ db: PrismaClient; biometrics?: Biometrics | undefined }> = async (app, { db, biometrics }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  app.get('/employees/:id/face', {
    preHandler: hr, schema: { params: employeeParams, response: { 200: FaceEnrollmentStatusSchema.nullable() } },
  }, async (req, reply) => {
    const row = await db.faceProfile.findUnique({
      where: { employeeId: req.params.id, companyId: req.user.companyId },
      select: { enrolledAt: true, noticeVersion: true },
    });
    return reply.header('Cache-Control', 'no-store').send(row ? status(row) : null);
  });

  app.put('/employees/:id/face', {
    preHandler: hr, bodyLimit: 1_250_000,
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
    schema: { params: employeeParams, body: FaceEnrollmentSchema, response: { 200: FaceEnrollmentStatusSchema } },
  }, async (req, reply) => {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    const { companyId, sub: actorId } = req.user;
    const employeeId = req.params.id;
    const employeeWhere = { id: employeeId, companyId, active: true };
    if (!await db.employee.findFirst({ where: employeeWhere, select: { id: true } })) {
      throw app.httpErrors.notFound('Empleado activo no encontrado');
    }
    const { body } = req;
    const uploaded = 'photo' in body;
    const photos = (uploaded ? [body.photo] : body.photos).map((image) => Buffer.from(image, 'base64'));
    let samples;
    try {
      samples = await biometrics.analyzer.analyze(photos);
    } catch {
      throw app.httpErrors.serviceUnavailable('No se pudo iniciar el análisis facial. Intenta de nuevo');
    }
    let descriptors: number[][];
    let frontIndex = 0;
    if (uploaded) {
      const sample = samples[0];
      const descriptor = sample && normalizeEmbedding(sample.embedding);
      if (!sample || !descriptor || !Number.isFinite(sample.yaw)) {
        throw app.httpErrors.badRequest('No se pudo reconocer un solo rostro. Elige una foto clara del empleado, con la cara completa y sin otras personas.');
      }
      if (Math.abs(sample.yaw) > defaultFacePolicy.frontalRadians) {
        throw app.httpErrors.badRequest('Elige una foto en la que el empleado mire de frente.');
      }
      descriptors = [descriptor];
    } else {
      const assessment = assessEnrollment(samples);
      if ('reason' in assessment) {
        switch (assessment.reason) {
          case 'UNREADABLE': throw app.httpErrors.badRequest(`No se pudo leer el rostro en la foto ${assessment.photo}. Acércate a la cámara y deja un solo rostro en pantalla.`);
          case 'LIVENESS': throw app.httpErrors.badRequest(`No se pudo verificar la presencia en la foto ${assessment.photo}. Ponte frente a una luz y evita reflejos o luz detrás de ti.`);
          case 'DIFFERENT': throw app.httpErrors.badRequest(`El rostro de la foto ${assessment.photo} no coincide con las anteriores. Mantén tu cara visible en las tres fotos.`);
          case 'FRONT': throw app.httpErrors.badRequest('Falta una foto de frente. Mira directo a la cámara y mantén la cabeza recta.');
          case 'TURNS': throw app.httpErrors.badRequest('Falta uno de los giros. En las dos últimas fotos, gira la cabeza un poco hacia lados opuestos, sin quedar de perfil.');
          default: throw app.httpErrors.badRequest('Completa las tres fotos para registrar el rostro.');
        }
      }
      ({ descriptors, frontIndex } = assessment);
    }
    const identity = { companyId, employeeId, model: faceModel };
    const sealed = biometrics.vault.seal(identity, descriptors);
    const reference = photos[frontIndex]!;
    const referencePhoto = biometrics.vault.sealReference(identity, reference);
    try {
      const enrolled = await db.$transaction(async (tx) => {
        if (!await tx.employee.findFirst({ where: employeeWhere, select: { id: true } })) {
          throw app.httpErrors.notFound('Empleado activo no encontrado');
        }
        await tx.faceChallenge.deleteMany({ where: { companyId, employeeId } });
        await tx.faceProfile.deleteMany({ where: { companyId, employeeId } });
        const row = await tx.faceProfile.create({
          data: { ...identity, sealed, referencePhoto, noticeVersion: req.body.noticeVersion, enrolledBy: actorId },
        });
        await tx.auditLog.create({
          data: { companyId, actorId, action: 'employee.face_enrolled', entity: 'Employee', entityId: employeeId,
            data: { noticeVersion: req.body.noticeVersion, source: uploaded ? 'UPLOAD' : 'CAMERA' } },
        });
        await tx.outboxEvent.create({
          data: { companyId, type: 'face.enrolled', payload: { employeeId } },
        });
        return status(row);
      }, { isolationLevel: 'Serializable' });
      return reply.header('Cache-Control', 'no-store').send(enrolled);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        throw app.httpErrors.conflict('El alta cambió al mismo tiempo. Vuelve a cargar el registro');
      }
      throw error;
    }
  });

  app.delete('/employees/:id/face', {
    preHandler: hr, schema: { params: employeeParams },
  }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    const employeeId = req.params.id;
    await db.$transaction(async (tx) => {
      await tx.faceChallenge.deleteMany({ where: { companyId, employeeId } });
      const result = await tx.faceProfile.deleteMany({ where: { companyId, employeeId } });
      if (result.count) await tx.auditLog.create({
        data: { companyId, actorId, action: 'employee.face_revoked', entity: 'Employee', entityId: employeeId },
      });
    }, { isolationLevel: 'Serializable' });
    return reply.code(204).send();
  });
};
