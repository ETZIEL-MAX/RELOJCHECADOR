import { CreatePunchRequestSchema, FaceChallengeRequestSchema, FaceChallengeSchema, PunchSchema } from '@relochecador/shared';
import type { FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { candidateTimes, localClock, rangeSchema, type PeriodRange } from '../../period-range.js';
import { hashDeviceToken } from '../auth/device-token.js';
import { faceModel, verifyFace, type FaceDecision } from '../biometrics/face-policy.js';
import type { Biometrics } from '../biometrics/face.routes.js';
import { buildPunchesWorkbook } from '../reports/excel.js';
import { evaluatePunchGeofence } from './geofence.js';

export const punchRoutes: FastifyPluginAsyncZod<{ db: PrismaClient; biometrics?: Biometrics | undefined }> = async (app, { db, biometrics }) => {
  const reviewers = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];
  const authenticatePunch: preHandlerAsyncHookHandler = async (req, reply) => {
    if (req.headers['x-device-token'] === undefined) await app.authenticate(req, reply);
  };

  async function locateEmployee(tx: Prisma.TransactionClient, req: FastifyRequest, employeeNumber?: string) {
    const token = req.headers['x-device-token'];
    let employee;
    let deviceId: string | null = null;
    let subject: string;
    if (token !== undefined) {
      if (req.headers.authorization || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
      }
      const device = await tx.device.findUnique({ where: { tokenHash: hashDeviceToken(token), active: true } });
      if (!device) throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
      if (!employeeNumber) throw app.httpErrors.badRequest('Indica el número de empleado');
      employee = await tx.employee.findFirst({
        where: { companyId: device.companyId, branchId: device.branchId, number: employeeNumber, active: true },
        include: { branch: true },
      });
      deviceId = device.id;
      subject = `device:${device.id}`;
    } else {
      const account = await tx.user.findUnique({
        where: {
          id: req.user.sub, companyId: req.user.companyId, active: true, role: 'EMPLOYEE',
          credentialVersion: req.user.cv ?? 0, temporaryPasswordExpiresAt: null,
        },
        select: { employeeId: true },
      });
      if (!account?.employeeId) throw app.httpErrors.forbidden('La cuenta no tiene un empleado activo asociado');
      employee = await tx.employee.findFirst({
        where: { id: account.employeeId, companyId: req.user.companyId, active: true },
        include: { branch: true },
      });
      subject = `user:${req.user.sub}:${req.user.cv ?? 0}`;
    }
    if (!employee || !employee.branch.active || employee.companyId !== employee.branch.companyId) {
      throw app.httpErrors.notFound('Empleado o sucursal no disponibles');
    }
    return { employee, deviceId, subject };
  }

  function branchForGps<T extends { lat: Prisma.Decimal; lng: Prisma.Decimal; radiusMeters: number; maxAccuracyMeters: number }>(branch: T) {
    const { lat, lng, ...fields } = branch;
    return { ...fields, lat: lat.toNumber(), lng: lng.toNumber() };
  }

  app.get('/punches/capabilities', async (_req, reply) =>
    reply.header('Cache-Control', 'no-store').send({ faceRequired: Boolean(biometrics) }));

  app.post('/punches/challenge', {
    preHandler: authenticatePunch,
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    schema: { body: FaceChallengeRequestSchema, response: { 200: FaceChallengeSchema } },
  }, async (req, reply) => {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    const { employee, subject } = await locateEmployee(db, req, req.body.employeeNumber);
    const owner = { companyId: employee.companyId, employeeId: employee.id };
    const profile = await db.faceProfile.findUnique({ where: owner, select: { id: true, model: true } });
    if (!profile || profile.model !== faceModel) throw app.httpErrors.conflict('Pide a RH que registre tu rostro antes de checar');
    const turn = randomInt(2) ? 'LEFT' : 'RIGHT';
    const expiresAt = new Date(Date.now() + 90_000);
    const row = await db.$transaction(async (tx) => {
      await tx.faceChallenge.deleteMany({ where: { OR: [{ expiresAt: { lte: new Date() } }, { ...owner, subject }] } });
      return tx.faceChallenge.create({ data: { ...owner, subject, profileId: profile.id, turn, expiresAt } });
    });
    return reply.header('Cache-Control', 'no-store').send({ id: row.id, turn, expiresAt: expiresAt.toISOString() });
  });

  async function list(companyId: string, range: PeriodRange) {
    const [company, rows, employees, branches] = await Promise.all([
      db.company.findUnique({ where: { id: companyId }, select: { name: true, timezone: true } }),
      db.punch.findMany({ where: { companyId, at: candidateTimes(range) }, orderBy: { at: 'asc' } }),
      db.employee.findMany({ where: { companyId }, select: { id: true, name: true, number: true } }),
      db.branch.findMany({ where: { companyId }, select: { id: true, name: true } }),
    ]);
    if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
    const local = localClock(company.timezone);
    const employeeMap = new Map(employees.map((employee) => [employee.id, employee]));
    const branchMap = new Map(branches.map((branch) => [branch.id, branch.name]));
    const punches = rows.flatMap((row) => {
      const { date } = local(row.at);
      if (date < range.start || date > range.end) return [];
      const employee = employeeMap.get(row.employeeId);
      const branchName = branchMap.get(row.branchId);
      return [{
        ...row, lat: row.lat.toNumber(), lng: row.lng.toNumber(), at: row.at.toISOString(),
        ...(employee && { employeeName: employee.name, employeeNumber: employee.number }),
        ...(branchName && { branchName }),
      }];
    });
    return { companyName: company.name, punches };
  }

  app.get('/punches', {
    preHandler: reviewers, schema: { querystring: rangeSchema, response: { 200: PunchSchema.array() } },
  }, async (req) => (await list(req.user.companyId, req.query)).punches);

  app.get('/reports/checadas.xlsx', {
    preHandler: reviewers, schema: { querystring: rangeSchema },
  }, async (req, reply) => {
    const workbook = await buildPunchesWorkbook({ ...req.query, ...await list(req.user.companyId, req.query) });
    await db.auditLog.create({
      data: { companyId: req.user.companyId, actorId: req.user.sub, ip: req.ip, action: 'punch.report_downloaded',
        entity: 'Punch', data: req.query },
    });
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="checadas_${req.query.start}_${req.query.end}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook);
  });

  app.patch('/punches/:id/review', {
    preHandler: reviewers,
    schema: {
      params: z.object({ id: z.uuid() }),
      body: z.object({ status: z.enum(['OK', 'REJECTED']), note: z.string().trim().min(1).max(500) }),
      response: { 200: PunchSchema },
    },
  }, async (req) => {
    const { companyId, sub: actorId } = req.user;
    const { id } = req.params;
    const { status, note } = req.body;
    try {
      const row = await db.$transaction(async (tx) => {
        const reviewed = await tx.punch.update({
          where: { companyId, id, status: 'REVIEW' },
          data: { status, reason: status === 'OK' ? null : 'MANUAL_REJECTION' },
        });
        await tx.auditLog.create({
          data: { companyId, actorId, action: 'punch.reviewed', entity: 'Punch', entityId: id, data: { status, note } },
        });
        if (status === 'REJECTED') {
          await tx.outboxEvent.create({
            data: { companyId, type: 'punch.rejected', payload: { punchId: id, employeeId: reviewed.employeeId, status } },
          });
        }
        return reviewed;
      });
      return { ...row, at: row.at.toISOString(), lat: row.lat.toNumber(), lng: row.lng.toNumber() };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw app.httpErrors.notFound('Checada pendiente no encontrada');
      }
      throw error;
    }
  });

  app.post('/punches', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { body: CreatePunchRequestSchema, response: { 201: PunchSchema } },
    preHandler: authenticatePunch,
  }, async (req, reply) => {
    const { type, lat, lng, accuracy, employeeNumber, faceProof } = req.body;
    const location = { type, lat, lng, accuracy };
    let face: { profileId: string; employeeId: string; subject: string; result: FaceDecision } | undefined;
    if (biometrics) {
      const source = await locateEmployee(db, req, employeeNumber);
      const { employee, subject } = source;
      const initialGps = evaluatePunchGeofence({
        ...location, branch: branchForGps(employee.branch), now: new Date(), recentPunches: [],
      });
      if (initialGps.status === 'OK') {
        if (!faceProof) throw app.httpErrors.badRequest('Completa la verificación facial antes de checar');
        const owner = { companyId: employee.companyId, employeeId: employee.id };
        const profile = await db.faceProfile.findUnique({ where: owner, select: { id: true, model: true, sealed: true } });
        if (!profile || profile.model !== faceModel) throw app.httpErrors.conflict('Pide a RH que registre tu rostro antes de checar');
        const where = { id: faceProof.challengeId, ...owner, subject, profileId: profile.id, expiresAt: { gt: new Date() } };
        const challenge = await db.faceChallenge.findFirst({ where, select: { turn: true } });
        if (!challenge || (challenge.turn !== 'LEFT' && challenge.turn !== 'RIGHT') ||
            (await db.faceChallenge.deleteMany({ where })).count !== 1) {
          throw app.httpErrors.conflict('El reto facial caducó o ya se usó. Inicia uno nuevo');
        }
        let samples;
        try {
          samples = await biometrics.analyzer.analyze(faceProof.frames.map((image) => Buffer.from(image, 'base64')));
        } catch {
          throw app.httpErrors.serviceUnavailable('No se pudo completar el análisis facial. Intenta de nuevo');
        }
        const [front, turned, returned] = samples;
        const result = front && turned && returned
          ? verifyFace([front, turned, returned], biometrics.vault.open({ ...owner, model: faceModel }, profile.sealed), challenge.turn)
          : { status: 'REJECTED' as const, reason: 'FACE_LIVENESS_FAILED' as const, score: null, liveness: 0 };
        face = { profileId: profile.id, employeeId: employee.id, subject, result };
      }
    }

    // El aislamiento serializable impide aceptar dos registros simultáneos
    // que hayan leído el mismo historial del empleado.
    for (let attempt = 1; ; attempt++) {
      try {
        const punch = await db.$transaction(async (tx) => {
          const { employee, deviceId, subject } = await locateEmployee(tx, req, employeeNumber);
          const now = new Date();
          const branch = branchForGps(employee.branch);
          const history = await tx.punch.findMany({
            where: {
              employeeId: employee.id, companyId: employee.companyId, status: { not: 'REJECTED' },
              at: { gte: new Date(now.getTime() - 60 * 60_000), lte: now },
            },
            select: { at: true, lat: true, lng: true, accuracy: true, type: true, status: true },
          });
          const gps = evaluatePunchGeofence({
            branch, lat, lng, accuracy, type, now,
            recentPunches: history.map((p) => ({ ...p, lat: p.lat.toNumber(), lng: p.lng.toNumber() })),
          });
          let result = { ...gps, faceScore: null as number | null, livenessScore: null as number | null };
          if (gps.status === 'OK') {
            if (biometrics) {
              const activeProfile = face && await tx.faceProfile.findUnique({
                where: { employeeId: employee.id, companyId: employee.companyId }, select: { id: true },
              });
              if (!face || face.employeeId !== employee.id || face.subject !== subject || activeProfile?.id !== face.profileId) {
                throw app.httpErrors.conflict('La identidad cambió o aún no está verificada. Inicia otro reto facial');
              }
              result = {
                distanceM: gps.distanceM, status: face.result.status, reason: face.result.reason,
                faceScore: face.result.score, livenessScore: face.result.liveness,
              };
            } else {
              result = { ...result, status: 'REVIEW', reason: 'BIOMETRY_PENDING' };
            }
          }
          const row = await tx.punch.create({
            data: {
              ...result, companyId: employee.companyId, employeeId: employee.id, branchId: branch.id,
              type, lat, lng, accuracy, at: now, deviceId,
            },
          });
          if (deviceId) await tx.device.update({ where: { id: deviceId }, data: { lastSeenAt: now } });
          await tx.outboxEvent.create({
            data: {
              companyId: employee.companyId,
              type: row.status === 'REJECTED' ? 'punch.rejected' : 'punch.recorded',
              payload: { punchId: row.id, employeeId: employee.id, status: row.status },
            },
          });
          return {
            ...row, lat: row.lat.toNumber(), lng: row.lng.toNumber(), at: row.at.toISOString(),
            employeeNumber: employee.number, employeeName: employee.name, branchName: branch.name,
          };
        }, { isolationLevel: 'Serializable' });
        return reply.code(201).send(punch);
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034') throw error;
        if (attempt === 3) throw app.httpErrors.serviceUnavailable('No se pudo registrar la checada. Intenta de nuevo');
      }
    }
  });
};
