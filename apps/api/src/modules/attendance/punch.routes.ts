import {
  AcceptPrivacyConsentSchema,
  ClientSiteSchema,
  CreatePunchRequestSchema,
  FaceChallengeRequestSchema,
  FaceChallengeSchema,
  OptionalModulesSchema,
  PrivacyConsentSchema,
  PunchEvidenceSchema,
  PunchSchema,
  suggestNextPunchType,
  TodayPunchesResponseSchema,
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
import { faceModel, identifyFace1toN, verifyFace, type FaceDecision } from '../biometrics/face-policy.js';
import type { Biometrics } from '../biometrics/face.routes.js';
import { buildPunchesWorkbook } from '../reports/excel.js';
import { evaluatePunchGeofence } from './geofence.js';
import { employeeBranchIds } from '../org/employee-branches.js';

export const punchRoutes: FastifyPluginAsyncZod<{ db: PrismaClient; biometrics?: Biometrics | undefined }> = async (app, { db, biometrics }) => {
  const reviewers = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];
  const authenticatePunch: preHandlerAsyncHookHandler = async (req, reply) => {
    if (req.headers['x-device-token'] === undefined) await app.authenticate(req, reply);
  };

  function deviceAllowsEmployee(
    device: { locationMode: 'FIXED' | 'MOBILE'; branchId: string | null },
    candidate: { workMode: WorkMode; branchId: string; allowedBranchIds: Prisma.JsonValue },
  ) {
    if (device.locationMode !== 'FIXED' || !device.branchId) return true;
    if (candidate.workMode === 'FIELD_SALES' || candidate.branchId === device.branchId) return true;
    return candidate.workMode === 'MULTI_BRANCH' && employeeBranchIds(candidate.allowedBranchIds).includes(device.branchId);
  }

  async function locateDevice(tx: Prisma.TransactionClient, req: FastifyRequest) {
    const token = req.headers['x-device-token'];
    if (req.headers.authorization || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
    }
    const device = await tx.device.findUnique({ where: { tokenHash: hashDeviceToken(token), active: true } });
    if (!device) throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
    let fixedBranch = null;
    if (device.locationMode === 'FIXED') {
      fixedBranch = device.branchId ? await tx.branch.findFirst({
        where: { id: device.branchId, companyId: device.companyId, active: true },
      }) : null;
      if (!fixedBranch) throw app.httpErrors.notFound('Sucursal del dispositivo no disponible');
    }
    return { device, fixedBranch, subject: `device:${device.id}` };
  }

  async function locateEmployee(tx: Prisma.TransactionClient, req: FastifyRequest, employeeNumber?: string) {
    const token = req.headers['x-device-token'];
    let employee;
    let deviceId: string | null = null;
    let deviceMode: 'FIXED' | 'MOBILE' | null = null;
    let fixedBranch = null;
    let subject: string;
    if (token !== undefined) {
      const located = await locateDevice(tx, req);
      if (!employeeNumber) throw app.httpErrors.badRequest('Indica el número de empleado');
      fixedBranch = located.fixedBranch;
      const candidate = await tx.employee.findFirst({
        where: { companyId: located.device.companyId, number: employeeNumber, active: true },
        include: { branch: true },
      });
      if (candidate && !deviceAllowsEmployee(located.device, candidate)) {
        throw app.httpErrors.notFound('Empleado o sucursal no disponibles');
      }
      employee = candidate;
      deviceId = located.device.id;
      deviceMode = located.device.locationMode;
      subject = located.subject;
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
    return { employee, deviceId, deviceMode, fixedBranch, subject };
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

  app.get('/punches/mobile-options', {
    preHandler: authenticatePunch,
    schema: {
      response: {
        200: z.object({
          fieldVisits: z.boolean(),
          offlineQueue: z.boolean(),
          clientSites: ClientSiteSchema.array(),
        }),
      },
    },
  }, async (req, reply) => {
    const isDevice = req.headers['x-device-token'] !== undefined;
    const companyId = isDevice
      ? (await locateDevice(db, req)).device.companyId
      : (await locateEmployee(db, req)).employee.companyId;
    const row = await db.companySettings.findUnique({ where: { companyId } });
    const parsed = OptionalModulesSchema.safeParse(row?.optionalModules ?? {});
    const fieldVisits = parsed.success && parsed.data.fieldVisits;
    const sites = fieldVisits
      ? (await db.clientSite?.findMany?.({ where: { companyId, active: true }, orderBy: { name: 'asc' } }) ?? [])
      : [];
    return reply.header('Cache-Control', 'no-store').send({
      fieldVisits,
      offlineQueue: !isDevice && parsed.success && parsed.data.offlineQueue,
      clientSites: sites.map((s) => ({ ...s, lat: s.lat?.toNumber() ?? null, lng: s.lng?.toNumber() ?? null })),
    });
  });

  app.get('/punches/today', {
    preHandler: app.authenticate,
    schema: { response: { 200: TodayPunchesResponseSchema } },
  }, async (req, reply) => {
    const { employee } = await locateEmployee(db, req);
    const company = await db.company.findUnique({ where: { id: employee.companyId }, select: { timezone: true } });
    if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
    const todayDate = localClock(company.timezone)(new Date()).date;
    const { punches } = await list(employee.companyId, { start: todayDate, end: todayDate }, employee.id);
    return reply.header('Cache-Control', 'no-store').send({
      date: todayDate,
      suggestedType: suggestNextPunchType(punches),
      punches,
    });
  });

  app.get('/punches/consent', {
    preHandler: app.authenticate,
    schema: { response: { 200: PrivacyConsentSchema.array() } },
  }, async (req, reply) => {
    const { employee } = await locateEmployee(db, req);
    const rows = await db.privacyConsent?.findMany?.({
      where: { companyId: employee.companyId, employeeId: employee.id },
      orderBy: { acceptedAt: 'asc' },
    }) ?? [];
    return reply.header('Cache-Control', 'no-store').send(
      rows.map((r) => ({ purpose: r.purpose, noticeVersion: r.noticeVersion, acceptedAt: r.acceptedAt.toISOString() })),
    );
  });

  app.post('/punches/consent', {
    preHandler: app.authenticate,
    schema: { body: AcceptPrivacyConsentSchema, response: { 200: PrivacyConsentSchema.array() } },
  }, async (req, reply) => {
    const { employee } = await locateEmployee(db, req);
    const uniquePurposes = [...new Set(req.body.purposes)];
    const saved = await db.$transaction(async (tx) => {
      const items = [];
      for (const purpose of uniquePurposes) {
        const row = await tx.privacyConsent.upsert({
          where: { companyId_employeeId_purpose: { companyId: employee.companyId, employeeId: employee.id, purpose } },
          create: {
            companyId: employee.companyId,
            employeeId: employee.id,
            purpose,
            noticeVersion: req.body.noticeVersion,
            ip: req.ip,
          },
          update: { noticeVersion: req.body.noticeVersion, acceptedAt: new Date(), ip: req.ip },
        });
        items.push(row);
      }
      await tx.auditLog.create({
        data: {
          companyId: employee.companyId,
          actorId: req.user.sub,
          ip: req.ip,
          action: 'employee.privacy_consent_accepted',
          entity: 'Employee',
          entityId: employee.id,
          data: { noticeVersion: req.body.noticeVersion, purposes: uniquePurposes },
        },
      });
      return items;
    });
    return reply.header('Cache-Control', 'no-store').send(
      saved.map((r) => ({ purpose: r.purpose, noticeVersion: r.noticeVersion, acceptedAt: r.acceptedAt.toISOString() })),
    );
  });

  app.post('/punches/challenge', {
    preHandler: authenticatePunch,
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    schema: { body: FaceChallengeRequestSchema, response: { 200: FaceChallengeSchema } },
  }, async (req, reply) => {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    const isDevice1toN = req.headers['x-device-token'] !== undefined && !req.body.employeeNumber;
    const turn = randomInt(2) ? 'LEFT' : 'RIGHT';
    const expiresAt = new Date(Date.now() + 90_000);
    if (isDevice1toN) {
      const { device, subject } = await locateDevice(db, req);
      const profiles = await db.faceProfile.findMany({
        where: { companyId: device.companyId, model: faceModel },
        select: { id: true },
      });
      if (profiles.length === 0) {
        throw app.httpErrors.conflict('No hay rostros registrados en la empresa para identificación en tablet');
      }
      const row = await db.$transaction(async (tx) => {
        await tx.faceChallenge.deleteMany({
          where: { OR: [{ expiresAt: { lte: new Date() } }, { companyId: device.companyId, employeeId: null, subject }] },
        });
        return tx.faceChallenge.create({
          data: { companyId: device.companyId, employeeId: null, profileId: null, subject, turn, expiresAt },
        });
      });
      return reply.header('Cache-Control', 'no-store').send({ id: row.id, turn, expiresAt: expiresAt.toISOString() });
    }
    const { employee, subject } = await locateEmployee(db, req, req.body.employeeNumber);
    const owner = { companyId: employee.companyId, employeeId: employee.id };
    const profile = await db.faceProfile.findUnique({ where: owner, select: { id: true, model: true } });
    if (!profile || profile.model !== faceModel) throw app.httpErrors.conflict('Pide a RH que registre tu rostro antes de checar');
    const row = await db.$transaction(async (tx) => {
      await tx.faceChallenge.deleteMany({ where: { OR: [{ expiresAt: { lte: new Date() } }, { ...owner, subject }] } });
      return tx.faceChallenge.create({ data: { ...owner, subject, profileId: profile.id, turn, expiresAt } });
    });
    return reply.header('Cache-Control', 'no-store').send({ id: row.id, turn, expiresAt: expiresAt.toISOString() });
  });

  function formatPunch<T extends {
    at: Date;
    offlineCapturedAt?: Date | null;
    lat: Prisma.Decimal | null;
    lng: Prisma.Decimal | null;
    faceScore?: number | null;
    livenessScore?: number | null;
    reviewPhoto?: Uint8Array | null;
  }>(row: T) {
    const { reviewPhoto, ...rest } = row;
    return {
      ...rest,
      lat: row.lat?.toNumber() ?? null,
      lng: row.lng?.toNumber() ?? null,
      faceScore: row.faceScore ?? null,
      livenessScore: row.livenessScore ?? null,
      hasReviewPhoto: Boolean(reviewPhoto),
      at: row.at.toISOString(),
      offlineCapturedAt: row.offlineCapturedAt?.toISOString() ?? null,
    };
  }

  async function list(companyId: string, range: PeriodRange, filterEmployeeId?: string) {
    const [company, rows, employees, branches, clientSites] = await Promise.all([
      db.company.findUnique({ where: { id: companyId }, select: { name: true, timezone: true } }),
      db.punch.findMany({
        where: { companyId, ...(filterEmployeeId && { employeeId: filterEmployeeId }), at: candidateTimes(range) },
        orderBy: { at: 'asc' },
      }),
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
        ...formatPunch(row),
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

  app.get('/punches/:id/evidence', {
    preHandler: reviewers,
    schema: {
      params: z.object({ id: z.uuid() }),
      response: { 200: PunchEvidenceSchema },
    },
  }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    const punch = await db.punch.findFirst({ where: { id: req.params.id, companyId } });
    if (!punch) throw app.httpErrors.notFound('Checada no encontrada');
    let referencePhoto: string | null = null;
    let reviewPhoto: string | null = null;
    if (biometrics) {
      const profile = await db.faceProfile.findUnique({
        where: { companyId, employeeId: punch.employeeId },
        select: { model: true, referencePhoto: true },
      });
      if (profile?.referencePhoto) {
        try {
          referencePhoto = biometrics.vault
            .openReference({ companyId, employeeId: punch.employeeId, model: profile.model }, profile.referencePhoto)
            .toString('base64');
        } catch {
          referencePhoto = null;
        }
      }
      if (punch.reviewPhoto && punch.status === 'REVIEW') {
        try {
          reviewPhoto = biometrics.vault
            .openReviewPhoto({ companyId, employeeId: punch.employeeId }, punch.reviewPhoto)
            .toString('base64');
        } catch {
          reviewPhoto = null;
        }
      }
    }
    await db.auditLog.create({
      data: {
        companyId,
        actorId,
        ip: req.ip,
        action: 'punch.evidence_viewed',
        entity: 'Punch',
        entityId: punch.id,
        data: { hasReference: Boolean(referencePhoto), hasReviewPhoto: Boolean(reviewPhoto) },
      },
    });
    return reply.header('Cache-Control', 'no-store').send({
      punchId: punch.id,
      employeeId: punch.employeeId,
      status: punch.status,
      reason: punch.reason,
      distanceM: punch.distanceM ?? null,
      faceScore: punch.faceScore ?? null,
      livenessScore: punch.livenessScore ?? null,
      referencePhoto,
      reviewPhoto,
    });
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
          data: { status, reason: status === 'OK' ? null : 'MANUAL_REJECTION', reviewPhoto: null },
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
      return formatPunch(row);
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
    let resolvedEmployeeNumber = employeeNumber;
    let frontJpeg: Buffer | undefined;
    let face: { profileId: string; employeeId: string; subject: string; result: FaceDecision } | undefined;
    if (biometrics && !offlineId) {
      const isDevice1toN = req.headers['x-device-token'] !== undefined && !resolvedEmployeeNumber;
      if (isDevice1toN) {
        if (!faceProof) throw app.httpErrors.badRequest('Completa la verificación facial o indica el número de empleado');
        const { device, subject } = await locateDevice(db, req);
        const where = {
          id: faceProof.challengeId,
          companyId: device.companyId,
          employeeId: null,
          subject,
          expiresAt: { gt: new Date() },
        };
        const challenge = await db.faceChallenge.findFirst({ where, select: { turn: true } });
        if (!challenge || (challenge.turn !== 'LEFT' && challenge.turn !== 'RIGHT') ||
            (await db.faceChallenge.deleteMany({ where })).count !== 1) {
          throw app.httpErrors.conflict('El reto facial caducó o ya se usó. Inicia uno nuevo');
        }
        const frameBuffers = faceProof.frames.map((image) => Buffer.from(image, 'base64'));
        frontJpeg = frameBuffers[0];
        let samples;
        try {
          samples = await biometrics.analyzer.analyze(frameBuffers);
        } catch {
          throw app.httpErrors.serviceUnavailable('No se pudo completar el análisis facial. Intenta de nuevo');
        }
        const [front, turned, returned] = samples;
        if (!front || !turned || !returned) {
          throw app.httpErrors.badRequest('No se pudo confirmar el movimiento o la presencia. Intenta de nuevo con buena luz');
        }
        const [activeEmployees, companyProfiles] = await Promise.all([
          db.employee.findMany({ where: { companyId: device.companyId, active: true }, include: { branch: true } }),
          db.faceProfile.findMany({ where: { companyId: device.companyId, model: faceModel } }),
        ]);
        const allowedEmployees = new Map(
          activeEmployees
            .filter((emp) => emp.branch.active && deviceAllowsEmployee(device, emp))
            .map((emp) => [emp.id, emp]),
        );
        const candidates = companyProfiles.flatMap((profile) => {
          if (!allowedEmployees.has(profile.employeeId)) return [];
          try {
            const templates = biometrics.vault.open(
              { companyId: device.companyId, employeeId: profile.employeeId, model: faceModel },
              profile.sealed,
            );
            return [{ employeeId: profile.employeeId, profileId: profile.id, templates }];
          } catch {
            return [];
          }
        });
        const match = identifyFace1toN([front, turned, returned], candidates, challenge.turn);
        if (match.kind === 'LIVENESS_FAILED') {
          throw app.httpErrors.badRequest('No se pudo confirmar el movimiento o la presencia. Intenta de nuevo con buena luz');
        }
        if (match.kind === 'AMBIGUOUS') {
          throw app.httpErrors.conflict('Coincidencia cercana entre empleados: escribe tu número de empleado para checar');
        }
        if (match.kind === 'NO_MATCH') {
          throw app.httpErrors.conflict('No se identificó tu rostro registrado. Escribe tu número de empleado o consulta a RH');
        }
        const matchedEmployee = allowedEmployees.get(match.employeeId);
        if (!matchedEmployee) throw app.httpErrors.notFound('Empleado o sucursal no disponibles');
        resolvedEmployeeNumber = matchedEmployee.number;
        face = { profileId: match.profileId, employeeId: match.employeeId, subject, result: match.decision };
      } else {
        const source = await locateEmployee(db, req, resolvedEmployeeNumber);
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
          const frameBuffers = faceProof.frames.map((image) => Buffer.from(image, 'base64'));
          frontJpeg = frameBuffers[0];
          let samples;
          try {
            samples = await biometrics.analyzer.analyze(frameBuffers);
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
    }

    // El aislamiento serializable impide aceptar dos registros simultáneos
    // que hayan leído el mismo historial del empleado.
    for (let attempt = 1; ; attempt++) {
      try {
        const punch = await db.$transaction(async (tx) => {
          const { employee, deviceId, deviceMode, fixedBranch, subject } = await locateEmployee(tx, req, resolvedEmployeeNumber);
          const now = new Date();
          const branch = branchForGps(fixedBranch ?? employee.branch);
          const gpsCtx = await resolveGpsContext(tx, employee, deviceMode, clientSiteId, isVisit);
          const receipt = (row: Awaited<ReturnType<typeof tx.punch.create>>) => ({
            ...formatPunch(row),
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
          let sealedReviewPhoto: Uint8Array<ArrayBuffer> | null = null;
          if (result.status === 'REVIEW' && biometrics && frontJpeg) {
            try {
              sealedReviewPhoto = Uint8Array.from(
                biometrics.vault.sealReviewPhoto({ companyId: employee.companyId, employeeId: employee.id }, frontJpeg),
              );
            } catch {
              sealedReviewPhoto = null;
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
              reviewPhoto: sealedReviewPhoto,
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
