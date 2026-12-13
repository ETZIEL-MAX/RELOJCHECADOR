import {
  CreatePunchRequestSchema,
  FaceChallengeRequestSchema,
  FaceChallengeSchema,
  OptionalModulesSchema,
  PunchSchema,
  type WorkMode,
} from '@relochecador/shared';
import type { FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash, randomInt } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { candidateTimes, dayMs, localClock, rangeSchema, type PeriodRange } from '../../period-range.js';
import { hashDeviceToken } from '../auth/device-token.js';
import { faceModel, verifyFace, type FaceDecision } from '../biometrics/face-policy.js';
import type { Biometrics } from '../biometrics/face.routes.js';
import { buildPunchesWorkbook } from '../reports/excel.js';
import { evaluatePunchGeofence } from './geofence.js';
import { employeeBranchIds } from '../org/employee-branches.js';

export const punchRoutes: FastifyPluginAsyncZod<{ db: PrismaClient; biometrics?: Biometrics | undefined }> = async (app, { db, biometrics }) => {
  const reviewers = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];
  const authenticatePunch: preHandlerAsyncHookHandler = async (req, reply) => {
    if (req.headers['x-device-token'] === undefined) await app.authenticate(req, reply);
  };

  async function locateEmployee(tx: Prisma.TransactionClient, req: FastifyRequest, employeeNumber?: string) {
    const token = req.headers['x-device-token'];
    let employee;
    let deviceId: string | null = null;
    let deviceMode: 'FIXED' | 'MOBILE' | null = null;
    let fixedBranch;
    let subject: string;
    if (token !== undefined) {
      if (req.headers.authorization || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
      }
      const device = await tx.device.findUnique({ where: { tokenHash: hashDeviceToken(token), active: true } });
      if (!device) throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
      if (!employeeNumber) throw app.httpErrors.badRequest('Indica el número de empleado');
      if (device.locationMode === 'FIXED') {
        fixedBranch = device.branchId && await tx.branch.findFirst({
          where: { id: device.branchId, companyId: device.companyId, active: true },
        });
        if (!fixedBranch) throw app.httpErrors.notFound('Sucursal del dispositivo no disponible');
      }
      const candidate = await tx.employee.findFirst({
        where: { companyId: device.companyId, number: employeeNumber, active: true },
        include: { branch: true },
      });
      if (
        candidate &&
        device.locationMode === 'FIXED' &&
        device.branchId &&
        candidate.workMode !== 'FIELD_SALES' &&
        candidate.branchId !== device.branchId &&
        !(candidate.workMode === 'MULTI_BRANCH' && employeeBranchIds(candidate.allowedBranchIds).includes(device.branchId))
      ) {
        throw app.httpErrors.notFound('Empleado o sucursal no disponibles');
      }
      employee = candidate;
      deviceId = device.id;
      deviceMode = device.locationMode;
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
    return { employee, deviceId, deviceMode, fixedBranch: fixedBranch || null, subject };
  }

  async function resolveGpsContext(
    tx: Prisma.TransactionClient,
    employee: { companyId: string; workMode: WorkMode; allowedBranchIds: Prisma.JsonValue; branch: { id: string; name: string; lat: Prisma.Decimal; lng: Prisma.Decimal; radiusMeters: number; maxAccuracyMeters: number } },
    deviceMode: 'FIXED' | 'MOBILE' | null,
    clientSiteId?: string,
    isVisit = false,
  ) {
    const allowedIds = employeeBranchIds(employee.allowedBranchIds);
    const [settingsRow, clientSite, allowedBranchRows] = await Promise.all([
      tx.companySettings?.findUnique?.({ where: { companyId: employee.companyId } }) ?? null,
      clientSiteId
        ? tx.clientSite.findFirst({ where: { id: clientSiteId, companyId: employee.companyId, active: true } })
        : null,
      employee.workMode === 'MULTI_BRANCH' && allowedIds.length > 0
        ? tx.branch.findMany({ where: { companyId: employee.companyId, active: true, id: { in: allowedIds } } })
        : [],
    ]);
    if (clientSiteId && !clientSite) throw app.httpErrors.notFound('Cliente o punto de visita no disponible');
    const parsed = OptionalModulesSchema.safeParse(settingsRow?.optionalModules ?? {});
    const modules = parsed.success ? parsed.data : OptionalModulesSchema.parse({});
    if (isVisit && !modules.fieldVisits) throw app.httpErrors.forbidden('Las visitas a clientes no están habilitadas');
    const effectiveWorkMode: WorkMode = deviceMode === 'MOBILE' ? 'FIELD_SALES' : employee.workMode;
    const allowedBranches = [
      branchForGps(employee.branch),
      ...allowedBranchRows.map((b) => branchForGps(b)),
    ];
    const targetSite =
      clientSite && clientSite.lat !== null && clientSite.lng !== null
        ? { lat: clientSite.lat.toNumber(), lng: clientSite.lng.toNumber(), radiusMeters: clientSite.radiusMeters }
        : null;
    return { effectiveWorkMode, allowedBranches, fakeGpsHeuristics: modules.fakeGpsHeuristics, targetSite, clientSite,
      offlineQueue: modules.offlineQueue };
  }

  function branchForGps<T extends { lat: Prisma.Decimal; lng: Prisma.Decimal; radiusMeters: number; maxAccuracyMeters: number }>(branch: T) {
    const { lat, lng, ...fields } = branch;
    return { ...fields, lat: lat.toNumber(), lng: lng.toNumber() };
  }

  app.get('/punches/capabilities', async (_req, reply) =>
    reply.header('Cache-Control', 'no-store').send({ faceRequired: Boolean(biometrics) }));

  app.get('/punches/mobile-options', { preHandler: app.authenticate }, async (req, reply) => {
    const { employee } = await locateEmployee(db, req);
    const row = await db.companySettings.findUnique({ where: { companyId: employee.companyId } });
    const parsed = OptionalModulesSchema.safeParse(row?.optionalModules ?? {});
    return reply.header('Cache-Control', 'no-store').send({
      fieldVisits: parsed.success && parsed.data.fieldVisits,
      offlineQueue: parsed.success && parsed.data.offlineQueue,
    });
  });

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
    const [company, rows, employees, branches, clientSites] = await Promise.all([
      db.company.findUnique({ where: { id: companyId }, select: { name: true, timezone: true } }),
      db.punch.findMany({ where: { companyId, at: candidateTimes(range) }, orderBy: { at: 'asc' } }),
      db.employee.findMany({ where: { companyId }, select: { id: true, name: true, number: true } }),
      db.branch.findMany({ where: { companyId }, select: { id: true, name: true } }),
      db.clientSite?.findMany?.({ where: { companyId }, select: { id: true, name: true } }) ?? [],
    ]);
    if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
    const local = localClock(company.timezone);
    const employeeMap = new Map(employees.map((employee) => [employee.id, employee]));
    const branchMap = new Map(branches.map((branch) => [branch.id, branch.name]));
    const siteMap = new Map(clientSites.map((site) => [site.id, site.name]));
    const punches = rows.flatMap((row) => {
      const { date } = local(row.at);
      if (date < range.start || date > range.end) return [];
      const employee = employeeMap.get(row.employeeId);
      const branchName = branchMap.get(row.branchId);
      const clientSiteName = row.clientSiteId ? siteMap.get(row.clientSiteId) : undefined;
      return [{
        ...row,
        lat: row.lat?.toNumber() ?? null,
        lng: row.lng?.toNumber() ?? null,
        at: row.at.toISOString(),
        offlineCapturedAt: row.offlineCapturedAt?.toISOString() ?? null,
        ...(employee && { employeeName: employee.name, employeeNumber: employee.number }),
        ...(branchName && { branchName }),
        ...(clientSiteName && { clientSiteName }),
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
      return {
        ...row,
        at: row.at.toISOString(),
        offlineCapturedAt: row.offlineCapturedAt?.toISOString() ?? null,
        lat: row.lat?.toNumber() ?? null,
        lng: row.lng?.toNumber() ?? null,
      };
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
    const { type, lat, lng, accuracy, employeeNumber, clientSiteId, note, offlineCapturedAt, faceProof } = req.body;
    const offlineId = req.body.offlineId ?? (offlineCapturedAt
      ? createHash('sha256').update(JSON.stringify([offlineCapturedAt, type, lat, lng, accuracy, clientSiteId, note]))
        .digest('hex').slice(0, 32).replace(/^(\w{8})(\w{4})(\w{4})(\w{4})(\w{12})$/, '$1-$2-$3-$4-$5')
      : undefined);
    const isVisit = type === 'VISIT_IN' || type === 'VISIT_OUT';
    if (!isVisit && (clientSiteId || note)) throw app.httpErrors.badRequest('El cliente y la nota requieren una checada de visita');
    const location = { type, lat, lng, accuracy };
    let face: { profileId: string; employeeId: string; subject: string; result: FaceDecision } | undefined;
    if (biometrics && !offlineId) {
      const source = await locateEmployee(db, req, employeeNumber);
      const { employee, deviceMode, fixedBranch, subject } = source;
      const gpsCtx = await resolveGpsContext(db, employee, deviceMode, clientSiteId, isVisit);
      const initialGps = evaluatePunchGeofence({
        ...location,
        branch: branchForGps(fixedBranch ?? employee.branch),
        requireBranch: Boolean(fixedBranch),
        workMode: gpsCtx.effectiveWorkMode,
        allowedBranches: gpsCtx.allowedBranches,
        targetSite: gpsCtx.targetSite,
        fakeGpsHeuristics: false,
        now: new Date(),
        recentPunches: [],
      });
      if (initialGps.status !== 'REJECTED') {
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
          const { employee, deviceId, deviceMode, fixedBranch, subject } = await locateEmployee(tx, req, employeeNumber);
          const now = new Date();
          const branch = branchForGps(fixedBranch ?? employee.branch);
          const gpsCtx = await resolveGpsContext(tx, employee, deviceMode, clientSiteId, isVisit);
          const receipt = (row: Awaited<ReturnType<typeof tx.punch.create>>) => ({
            ...row,
            lat: row.lat?.toNumber() ?? null,
            lng: row.lng?.toNumber() ?? null,
            at: row.at.toISOString(),
            offlineCapturedAt: row.offlineCapturedAt?.toISOString() ?? null,
            employeeNumber: employee.number,
            employeeName: employee.name,
            branchName: branch.name,
            ...(gpsCtx.clientSite && { clientSiteName: gpsCtx.clientSite.name }),
          });
          if (offlineId && offlineCapturedAt) {
            if (!gpsCtx.offlineQueue || deviceId) {
              throw app.httpErrors.forbidden('La checada sin conexión no está habilitada para este acceso');
            }
            const prior = await tx.punch.findUnique({
              where: { companyId_employeeId_offlineId: { companyId: employee.companyId, employeeId: employee.id, offlineId } },
            });
            if (prior) return receipt(prior);
            const captured = Date.parse(offlineCapturedAt);
            if (captured < now.getTime() - dayMs || captured > now.getTime() + 5 * 60_000) {
              throw app.httpErrors.badRequest('La hora de la checada sin conexión está fuera de la ventana permitida');
            }
          }
          const history = offlineId ? [] : await tx.punch.findMany({
            where: {
              employeeId: employee.id, companyId: employee.companyId, status: { not: 'REJECTED' },
              offlineCapturedAt: null,
              at: { gte: new Date(now.getTime() - 60 * 60_000), lte: now },
            },
            select: { at: true, lat: true, lng: true, accuracy: true, type: true, status: true },
          });
          const gps = evaluatePunchGeofence({
            branch,
            requireBranch: Boolean(fixedBranch),
            workMode: gpsCtx.effectiveWorkMode,
            allowedBranches: gpsCtx.allowedBranches,
            targetSite: gpsCtx.targetSite,
            fakeGpsHeuristics: gpsCtx.fakeGpsHeuristics,
            lat, lng, accuracy, type, now,
            recentPunches: history.flatMap(({ lat, lng, accuracy, ...p }) => lat !== null && lng !== null
              ? [{ ...p, lat: lat.toNumber(), lng: lng.toNumber(), ...(accuracy !== null && { accuracy }) }] : []),
          });
          let result = { ...gps, faceScore: null as number | null, livenessScore: null as number | null };
          if (gps.status !== 'REJECTED') {
            if (offlineId) {
              result = { ...result, status: 'REVIEW', reason: 'OFFLINE_SYNC' };
            } else if (biometrics) {
              const activeProfile = face && await tx.faceProfile.findUnique({
                where: { employeeId: employee.id, companyId: employee.companyId }, select: { id: true },
              });
              if (!face || face.employeeId !== employee.id || face.subject !== subject || activeProfile?.id !== face.profileId) {
                throw app.httpErrors.conflict('La identidad cambió o aún no está verificada. Inicia otro reto facial');
              }
              result = {
                distanceM: gps.distanceM,
                status: gps.status === 'REVIEW' && face.result.status === 'OK' ? 'REVIEW' : face.result.status,
                reason: gps.status === 'REVIEW' && face.result.status === 'OK' ? gps.reason : face.result.reason,
                faceScore: face.result.score,
                livenessScore: face.result.liveness,
              };
            } else {
              result = {
                ...result,
                status: 'REVIEW',
                reason: gps.status === 'REVIEW' ? gps.reason : 'BIOMETRY_PENDING',
              };
            }
          }
          const row = await tx.punch.create({
            data: {
              ...result,
              companyId: employee.companyId,
              employeeId: employee.id,
              branchId: branch.id,
              clientSiteId: clientSiteId ?? null,
              note: note ?? null,
              offlineId: offlineId ?? null,
              offlineCapturedAt: offlineCapturedAt ? new Date(offlineCapturedAt) : null,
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
          return receipt(row);
        }, { isolationLevel: 'Serializable' });
        return reply.code(201).send(punch);
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || (error.code !== 'P2034' && !(offlineId && error.code === 'P2002'))) throw error;
        if (attempt === 3) throw app.httpErrors.serviceUnavailable('No se pudo registrar la checada. Intenta de nuevo');
      }
    }
  });
};
