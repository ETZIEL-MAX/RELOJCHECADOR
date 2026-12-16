import {
  AcceptPrivacyConsentSchema,
  ClientSiteSchema,
  CreatePunchRequestSchema,
  FaceChallengeRequestSchema,
  FaceChallengeSchema,
  OfflineLocalPunchSchema,
  OfflineLocalReceiptSchema,
  OptionalModulesSchema,
  PrivacyConsentSchema,
  PunchEvidenceSchema,
  PunchSchema,
  suggestNextPunchType,
  TodayPunchesResponseSchema,
  type PunchType,
  type WorkMode,
} from '@relochecador/shared';
import type { FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { localClock, punchTimes, rangeSchema, type PeriodRange } from '../../period-range.js';
import { hashDeviceToken } from '../auth/device-token.js';
import { faceModel, guideFace, identifyFace1toN, quickPresencePolicy, stationPresencePolicy, verifyFace, type FaceDecision, type FaceSample } from '../biometrics/face-policy.js';
import type { Biometrics } from '../biometrics/face.routes.js';
import { buildPunchesWorkbook } from '../reports/excel.js';
import { evaluatePunchGeofence } from './geofence.js';
import { CONSENT_CONFIRMED } from '../consent.js';
import { employeeBranchIds } from '../org/employee-branches.js';

// Solo puntajes y pose (nunca fotos ni plantillas), para diagnosticar por qué no pasa un rostro.
const faceReadings = (samples: (FaceSample | null | undefined)[]) => samples.map((s) =>
  s ? { yaw: +s.yaw.toFixed(2), live: +s.live.toFixed(2), real: +s.real.toFixed(2) } : 'sin rostro');

// Frena a quien prueba PINs al azar: 5 fallos seguidos bloquean al equipo o la cuenta 10 minutos.
const PIN_MAX_FAILURES = 5;
const PIN_LOCK_MS = 10 * 60_000;

export const punchRoutes: FastifyPluginAsyncZod<{ db: PrismaClient; biometrics?: Biometrics | undefined; standalone?: boolean }> = async (app, { db, biometrics, standalone }) => {
  const reviewers = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];
  // Las capturas nuevas de revisión viven solo en el proceso y se pierden al reiniciarlo.
  const reviewImages = new Map<string, { sealed: Uint8Array; expiresAt: number }>();
  const imageKey = (companyId: string, punchId: string) => `${companyId}:${punchId}`;
  function reviewImage(companyId: string, punchId: string) {
    const key = imageKey(companyId, punchId);
    const item = reviewImages.get(key);
    if (item && item.expiresAt <= Date.now()) { reviewImages.delete(key); return undefined; }
    return item?.sealed;
  }
  function rememberReviewImage(companyId: string, punchId: string, sealed: Uint8Array) {
    for (const [key, item] of reviewImages) if (item.expiresAt <= Date.now()) reviewImages.delete(key);
    while (reviewImages.size >= 100) reviewImages.delete(reviewImages.keys().next().value!);
    reviewImages.set(imageKey(companyId, punchId), { sealed, expiresAt: Date.now() + 7 * 24 * 60 * 60_000 });
  }
  const pinFailures = new Map<string, { count: number; until: number }>();
  const pinLocked = (key: string) => {
    const entry = pinFailures.get(key);
    if (entry && entry.until <= Date.now()) { pinFailures.delete(key); return false; }
    return (entry?.count ?? 0) >= PIN_MAX_FAILURES;
  };
  const pinFailed = (key: string) => {
    const entry = pinFailures.get(key);
    pinFailures.set(key, { count: (entry && entry.until > Date.now() ? entry.count : 0) + 1, until: Date.now() + PIN_LOCK_MS });
  };
  const authenticatePunch: preHandlerAsyncHookHandler = async (req, reply) => {
    // Nadie checa sin un equipo vinculado (código de dispositivo) o una cuenta de empleado (enlace de RH).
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

  async function locateEmployee(tx: Prisma.TransactionClient, req: FastifyRequest, employeeNumber?: string, identifiedId?: string) {
    const token = req.headers['x-device-token'];
    let employee;
    let deviceId: string | null = null;
    let deviceMode: 'FIXED' | 'MOBILE' | null = null;
    let fixedBranch = null;
    let subject: string;
    if (token !== undefined) {
      const located = await locateDevice(tx, req);
      if (!employeeNumber && !identifiedId) throw app.httpErrors.badRequest('Completa la verificación facial');
      fixedBranch = located.fixedBranch;
      const candidate = await tx.employee.findFirst({
        where: { companyId: located.device.companyId, ...(identifiedId ? { id: identifiedId } : { number: employeeNumber! }), active: true },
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

  /** ¿Tiene registrado hoy (hora de la empresa) un día de teletrabajo aprobado? */
  async function hasTeleworkToday(tx: Prisma.TransactionClient, companyId: string, employeeId: string) {
    const company = await tx.company?.findUnique?.({ where: { id: companyId }, select: { timezone: true } });
    const today = localClock(company?.timezone ?? 'UTC')(new Date()).date;
    const row = await tx.leaveRecord?.findFirst?.({
      where: { companyId, employeeId, kind: 'TELEWORK', status: 'APPROVED', start: { lte: today }, end: { gte: today } }, select: { id: true },
    });
    return Boolean(row);
  }

  async function resolveGpsContext(
    tx: Prisma.TransactionClient,
    employee: { id: string; companyId: string; workMode: WorkMode; allowedBranchIds: Prisma.JsonValue; branch: { id: string; name: string; lat: Prisma.Decimal; lng: Prisma.Decimal; radiusMeters: number; maxAccuracyMeters: number } },
    deviceMode: 'FIXED' | 'MOBILE' | null,
    clientSiteId?: string,
    isVisit = false,
  ) {
    const allowedIds = employeeBranchIds(employee.allowedBranchIds);
    const [settingsRow, clientSite, allowedBranchRows, teleworkToday] = await Promise.all([
      tx.companySettings?.findUnique?.({ where: { companyId: employee.companyId } }) ?? null,
      clientSiteId
        ? tx.clientSite.findFirst({ where: { id: clientSiteId, companyId: employee.companyId, active: true } })
        : null,
      employee.workMode === 'MULTI_BRANCH' && allowedIds.length > 0
        ? tx.branch.findMany({ where: { companyId: employee.companyId, active: true, id: { in: allowedIds } } })
        : [],
      hasTeleworkToday(tx, employee.companyId, employee.id),
    ]);
    if (clientSiteId && !clientSite) throw app.httpErrors.notFound('Cliente o punto de visita no disponible');
    const parsed = OptionalModulesSchema.safeParse(settingsRow?.optionalModules ?? {});
    const modules = parsed.success ? parsed.data : OptionalModulesSchema.parse({});
    if (isVisit && !modules.fieldVisits) throw app.httpErrors.forbidden('Las visitas a clientes no están habilitadas');
    // Un día de teletrabajo registrado permite checar fuera de la sucursal.
    const effectiveWorkMode: WorkMode = deviceMode === 'MOBILE' || teleworkToday ? 'FIELD_SALES' : employee.workMode;
    const allowedBranches = [
      branchForGps(employee.branch),
      ...allowedBranchRows.map((b) => branchForGps(b)),
    ];
    const targetSite =
      clientSite && clientSite.lat !== null && clientSite.lng !== null
        ? { lat: clientSite.lat.toNumber(), lng: clientSite.lng.toNumber(), radiusMeters: clientSite.radiusMeters }
        : null;
    // La detección anti-Fake GPS ya no es opcional: siempre se aplica.
    return { effectiveWorkMode, allowedBranches, fakeGpsHeuristics: true, targetSite, clientSite,
      offlineQueue: modules.offlineQueue };
  }

  function branchForGps<T extends { lat: Prisma.Decimal; lng: Prisma.Decimal; radiusMeters: number; maxAccuracyMeters: number }>(branch: T) {
    const { lat, lng, ...fields } = branch;
    return { ...fields, lat: lat.toNumber(), lng: lng.toNumber() };
  }

  app.get('/punches/capabilities', async (_req, reply) =>
    reply.header('Cache-Control', 'no-store').send({ faceRequired: Boolean(biometrics), standalone: Boolean(standalone) }));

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
      rows.map((r) => ({ purpose: r.purpose, acceptedAt: r.acceptedAt.toISOString() })),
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
            noticeVersion: CONSENT_CONFIRMED,
            ip: req.ip,
          },
          update: { acceptedAt: new Date(), ip: req.ip },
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
          data: { purposes: uniquePurposes },
        },
      });
      return items;
    });
    return reply.header('Cache-Control', 'no-store').send(
      saved.map((r) => ({ purpose: r.purpose, acceptedAt: r.acceptedAt.toISOString() })),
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
      const located = await locateDevice(db, req);
      const companyId = located.device.companyId;
      const subject = located.subject;
      const profiles = await db.faceProfile.findMany({
        where: { companyId, model: faceModel },
        select: { id: true },
      });
      if (profiles.length === 0) {
        throw app.httpErrors.conflict('No hay rostros registrados en la empresa para identificación en tablet');
      }
      const row = await db.$transaction(async (tx) => {
        await tx.faceChallenge.deleteMany({
          where: { expiresAt: { lte: new Date() } },
        });
        return tx.faceChallenge.create({
          data: { id: randomUUID(), companyId, employeeId: null, profileId: null, subject, turn, expiresAt },
        });
      });
      return reply.header('Cache-Control', 'no-store').send({ id: row.id, turn, expiresAt: expiresAt.toISOString() });
    }
    const { employee, subject } = await locateEmployee(db, req, req.body.employeeNumber);
    await requireRulesAccepted(req, employee);
    const owner = { companyId: employee.companyId, employeeId: employee.id };
    const profile = await db.faceProfile.findUnique({ where: owner, select: { id: true, model: true } });
    if (!profile || profile.model !== faceModel) throw app.httpErrors.conflict('Pide a RH que registre tu rostro antes de checar');
    const row = await db.$transaction(async (tx) => {
      await tx.faceChallenge.deleteMany({ where: { OR: [{ expiresAt: { lte: new Date() } }, { ...owner, subject }] } });
      return tx.faceChallenge.create({ data: { ...owner, subject, profileId: profile.id, turn, expiresAt } });
    });
    return reply.header('Cache-Control', 'no-store').send({ id: row.id, turn, expiresAt: expiresAt.toISOString() });
  });

  /** En el celular de cada persona, si la empresa publicó su reglamento hay que aceptarlo antes de checar. */
  async function requireRulesAccepted(req: FastifyRequest, employee: { companyId: string; id: string }) {
    if (req.headers['x-device-token'] !== undefined) return;
    const rules = await db.companyRules?.findUnique?.({ where: { companyId: employee.companyId }, select: { version: true } });
    if (!rules) return;
    const accepted = await db.rulesAcceptance.findUnique({
      where: { companyId_employeeId: { companyId: employee.companyId, employeeId: employee.id } }, select: { version: true },
    });
    if (accepted?.version !== rules.version) throw app.httpErrors.conflict('Lee y acepta el reglamento interno de la empresa antes de checar');
  }

  function formatPunch<T extends {
    id: string;
    companyId: string;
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
      hasReviewPhoto: Boolean(reviewPhoto || reviewImage(row.companyId, row.id)),
      at: row.at.toISOString(),
      offlineCapturedAt: row.offlineCapturedAt?.toISOString() ?? null,
    };
  }

  async function list(companyId: string, range: PeriodRange, filterEmployeeId?: string) {
    const [company, rows, employees, branches, clientSites] = await Promise.all([
      db.company.findUnique({ where: { id: companyId }, select: { name: true, timezone: true } }),
      db.punch.findMany({
        where: { companyId, ...(filterEmployeeId && { employeeId: filterEmployeeId }), ...punchTimes(range) },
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
    const punches = rows.sort((a, b) => (a.offlineCapturedAt ?? a.at).getTime() - (b.offlineCapturedAt ?? b.at).getTime()).flatMap((row) => {
      const { date } = local(row.offlineCapturedAt ?? row.at);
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
    return { companyName: company.name, timezone: company.timezone, punches };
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
      const sealedPhoto = reviewImage(companyId, punch.id) ?? punch.reviewPhoto;
      if (sealedPhoto && punch.status === 'REVIEW') {
        try {
          reviewPhoto = biometrics.vault
            .openReviewPhoto({ companyId, employeeId: punch.employeeId }, sealedPhoto)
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
        const before = await tx.punch.findFirst({ where: { companyId, id, status: 'REVIEW' }, select: { status: true, reason: true } });
        const reviewed = await tx.punch.update({
          where: { companyId, id, status: 'REVIEW' },
          data: { status, reason: status === 'OK' ? null : 'MANUAL_REJECTION', reviewPhoto: null },
        });
        await tx.auditLog.create({
          data: { companyId, actorId, action: 'punch.reviewed', entity: 'Punch', entityId: id, data: { status, note, before } },
        });
        if (status === 'REJECTED') {
          await tx.outboxEvent.create({
            data: { companyId, type: 'punch.rejected', payload: { punchId: id, employeeId: reviewed.employeeId, status } },
          });
        }
        return reviewed;
      });
      reviewImages.delete(imageKey(companyId, id));
      return formatPunch(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw app.httpErrors.notFound('Checada pendiente no encontrada');
      }
      throw error;
    }
  });

  app.patch('/punches/offline-review', {
    preHandler: reviewers,
    schema: {
      body: z.object({ ids: z.array(z.uuid()).min(1).max(50), note: z.string().trim().min(1).max(500) }),
      response: { 200: z.object({ approved: z.number() }) },
    },
  }, async (req) => {
    const { companyId, sub: actorId } = req.user;
    const ids = new Set(req.body.ids);
    await db.$transaction(async (tx) => {
      for (const id of ids) {
        try {
          await tx.punch.update({
            where: { companyId, id, status: 'REVIEW', reason: 'OFFLINE_SYNC', offlineCapturedAt: { not: null } },
            data: { status: 'OK', reason: null, reviewPhoto: null },
          });
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
            throw app.httpErrors.conflict('Una checada seleccionada ya se revisó o necesita revisión individual');
          }
          throw error;
        }
        await tx.auditLog.create({
          data: { companyId, actorId, action: 'punch.reviewed', entity: 'Punch', entityId: id,
            data: { status: 'OK', note: req.body.note } },
        });
      }
    });
    for (const id of ids) reviewImages.delete(imageKey(companyId, id));
    return { approved: ids.size };
  });

  // Instantánea completa para dispositivos vinculados; no incluye fotos ni registros de nómina.
  app.get('/punches/offline-profiles', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { response: { 200: z.object({ model: z.literal(faceModel), profiles: z.array(z.object({
      employeeId: z.uuid(), templates: z.array(z.array(z.number().finite()).length(1024)).min(1),
    })) }) } },
  }, async (req, reply) => {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    const snapshot = await db.$transaction(async (tx) => {
      const { device } = await locateDevice(tx, req);
      const [employees, profiles] = await Promise.all([
        tx.employee.findMany({ where: { companyId: device.companyId, active: true }, include: { branch: true } }),
        tx.faceProfile.findMany({ where: { companyId: device.companyId, model: faceModel } }),
      ]);
      const allowed = new Set(employees.filter((employee) => employee.branch.active && deviceAllowsEmployee(device, employee)).map((employee) => employee.id));
      return profiles.filter((profile) => allowed.has(profile.employeeId)).map((profile) => ({
        employeeId: profile.employeeId,
        templates: biometrics.vault.open({ companyId: device.companyId, employeeId: profile.employeeId, model: faceModel }, profile.sealed),
      }));
    }, { isolationLevel: 'Serializable' });
    return reply.header('Cache-Control', 'no-store, private').header('Pragma', 'no-cache').send({ model: faceModel, profiles: snapshot });
  });

  // El dispositivo declara una identificación realizada sin conexión; el servidor no puede verificar el rostro retroactivamente.
  app.post('/punches/offline-local', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    schema: { body: OfflineLocalPunchSchema, response: { 200: OfflineLocalReceiptSchema, 201: OfflineLocalReceiptSchema } },
  }, async (req, reply) => {
    const { device } = await locateDevice(db, req);
    const { offlineId, employeeId, type, capturedAt, location } = req.body;
    const captured = new Date(capturedAt);
    if (captured.getTime() > Date.now() + 5 * 60_000) throw app.httpErrors.badRequest('La fecha de la checada está en el futuro.');
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await db.$transaction(async (tx) => {
          const located = await locateDevice(tx, req);
          if (located.device.id !== device.id) throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
          const existing = await tx.punch.findUnique({ where: { companyId_offlineId: { companyId: device.companyId, offlineId } } });
          if (existing) {
            if (existing.deviceId !== device.id || existing.employeeId !== employeeId || existing.type !== type ||
                existing.offlineCapturedAt?.getTime() !== captured.getTime() || existing.lat?.toNumber() !== (location?.lat ?? undefined) ||
                existing.lng?.toNumber() !== (location?.lng ?? undefined) || existing.accuracy !== (location?.accuracy ?? null) ||
                existing.note !== 'Identificación local sin conexión') {
              throw app.httpErrors.conflict('El identificador de checada ya se usó con otros datos o en otro dispositivo.');
            }
            return { row: existing, duplicate: true };
          }
          const employee = await tx.employee.findFirst({ where: { id: employeeId, companyId: device.companyId, active: true }, include: { branch: true } });
          if (!employee || !employee.branch.active || !deviceAllowsEmployee(device, employee)) throw app.httpErrors.notFound('Empleado o sucursal no disponibles');
          const { fixedBranch } = located;
          const branch = branchForGps(fixedBranch ?? employee.branch);
          const gpsCtx = await resolveGpsContext(tx, employee, device.locationMode);
          const gps = location ? evaluatePunchGeofence({ ...location, type, branch, requireBranch: Boolean(fixedBranch),
            workMode: gpsCtx.effectiveWorkMode, allowedBranches: gpsCtx.allowedBranches, fakeGpsHeuristics: gpsCtx.fakeGpsHeuristics,
            now: captured, recentPunches: [] }) : null;
          const rejected = gps?.status === 'REJECTED';
          const row = await tx.punch.create({ data: { companyId: device.companyId, employeeId, branchId: branch.id, deviceId: device.id,
            offlineId, offlineCapturedAt: captured, type, at: new Date(), lat: location?.lat ?? null, lng: location?.lng ?? null,
            accuracy: location?.accuracy ?? null, distanceM: gps?.distanceM ?? null, status: gps?.status ?? 'REVIEW',
            reason: gps ? gps.reason : 'OFFLINE_LOCATION_UNAVAILABLE',
            note: 'Identificación local sin conexión' } });
          await tx.outboxEvent.create({ data: { companyId: device.companyId, type: rejected ? 'punch.rejected' : 'punch.recorded',
            payload: { punchId: row.id, employeeId, status: row.status } } });
          return { row, duplicate: false };
        }, { isolationLevel: 'Serializable' });
        return reply.code(result.duplicate ? 200 : 201).header('Cache-Control', 'no-store').send({ eventId: offlineId, punch: formatPunch(result.row) });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !['P2002', 'P2034'].includes(error.code) || attempt >= 3) throw error;
      }
    }
  });

  // Solo dice hacia dónde mover el rostro; no identifica a nadie ni guarda la imagen.
  app.post('/punches/face-guide', {
    bodyLimit: 300_000,
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    schema: { body: z.object({ photo: z.base64().min(24).max(240_000) }), response: { 200: z.object({ guide: z.string() }) } },
  }, async (req, reply) => {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    let sample;
    try { [sample] = await biometrics.analyzer.analyze([Buffer.from(req.body.photo, 'base64')]); }
    catch { throw app.httpErrors.serviceUnavailable('No se pudo analizar el rostro. Intenta de nuevo.'); }
    return reply.header('Cache-Control', 'no-store').send({ guide: guideFace(sample) });
  });

  // Análisis facial rápido con una imagen y comprobación pasiva de presencia.
  app.post('/punches/automatic-face', {
    bodyLimit: 300_000,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { body: z.object({ photo: z.base64().min(24).max(240_000), lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000), attemptId: z.uuid().optional() }),
      response: { 200: PunchSchema, 201: PunchSchema, 428: z.object({ message: z.string(), challenge: FaceChallengeSchema }) } },
  }, async (req, reply) => {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    const token = req.headers['x-device-token'];
    if (token === undefined) throw app.httpErrors.unauthorized('Acceso al checador no válido');
    const located = await locateDevice(db, req);
    const companyId = located.device.companyId;
    const findAttempt = async (tx: Prisma.TransactionClient) => {
      if (!req.body.attemptId) return null;
      const prior = await tx.punch.findUnique({ where: { companyId_offlineId: { companyId, offlineId: req.body.attemptId } } });
      if (!prior) return null;
      if (prior.deviceId !== (located?.device.id ?? null) || prior.offlineCapturedAt !== null || prior.note !== null ||
          prior.lat?.toNumber() !== req.body.lat || prior.lng?.toNumber() !== req.body.lng || prior.accuracy !== req.body.accuracy) {
        throw app.httpErrors.conflict('El identificador de checada ya se usó con otros datos.');
      }
      const [employee, branch] = await Promise.all([
        tx.employee.findFirst({ where: { id: prior.employeeId, companyId }, select: { name: true, number: true } }),
        tx.branch.findFirst({ where: { id: prior.branchId, companyId }, select: { name: true } }),
      ]);
      return { ...formatPunch(prior), ...(employee && { employeeName: employee.name, employeeNumber: employee.number }),
        ...(branch && { branchName: branch.name }) };
    };
    const previous = await findAttempt(db);
    if (previous) return reply.code(200).header('Cache-Control', 'no-store').send(previous);
    let sample;
    const photo = Buffer.from(req.body.photo, 'base64');
    try { [sample] = await biometrics.analyzer.analyze([photo]); }
    catch { throw app.httpErrors.serviceUnavailable('No se pudo analizar el rostro. Intenta de nuevo.'); }
    req.log.info({ face: faceReadings([sample]) }, 'lectura facial automática');
    if (!sample) throw app.httpErrors.badRequest('No se detectó un rostro. Mira de frente y acércate.');
    if (![sample.live, sample.real].every((value) => Number.isFinite(value) && value >= 0 && value <= 1) ||
        sample.live < quickPresencePolicy.liveMin || sample.real < quickPresencePolicy.realMin) {
      throw app.httpErrors.badRequest('No se pudo confirmar la presencia. Mira de frente con buena luz e intenta otra vez.');
    }
    const [employees, profiles] = await Promise.all([
      db.employee.findMany({ where: { companyId, active: true }, include: { branch: true } }),
      db.faceProfile.findMany({ where: { companyId, model: faceModel } }),
    ]);
    const allowed = new Map(employees.filter((item) => item.branch.active && (!located || deviceAllowsEmployee(located.device, item))).map((item) => [item.id, item]));
    const scores = profiles.flatMap((profile) => {
      if (!allowed.has(profile.employeeId)) return [];
      try {
        const vectors = biometrics.vault.open({ companyId, employeeId: profile.employeeId, model: faceModel }, profile.sealed);
        return [{ employeeId: profile.employeeId, profileId: profile.id, score: Math.max(...vectors.map((vector) => vector.reduce((sum, value, index) => sum + value * sample.embedding[index]!, 0))) }];
      } catch { return []; }
    }).sort((a, b) => b.score - a.score);
    const match = scores[0];
    if (!match || match.score < .55) throw app.httpErrors.conflict('No se encontró un rostro registrado que coincida.');
    const count = await db.punch.count({ where: { companyId, employeeId: match.employeeId, status: 'OK' } });
    if (count % 100 === 99) {
      const turn = randomInt(2) ? 'LEFT' : 'RIGHT';
      const expiresAt = new Date(Date.now() + 90_000);
      const subject = located.subject;
      const challenge = await db.faceChallenge.create({ data: { companyId, employeeId: null, profileId: null, subject, turn, expiresAt } });
      return reply.code(428).header('Cache-Control', 'no-store').send({
        message: 'Para esta checada, sigue mirando de frente un momento.',
        challenge: { id: challenge.id, turn, expiresAt: expiresAt.toISOString() },
      });
    }
    let row;
    try { row = await db.$transaction(async (tx) => {
      const duplicate = await findAttempt(tx);
      if (duplicate) return { duplicate };
      const employee = await tx.employee.findFirst({ where: { id: match.employeeId, companyId, active: true }, include: { branch: true } });
      const profile = await tx.faceProfile.findUnique({ where: { companyId, employeeId: match.employeeId }, select: { id: true } });
      if (!employee || !employee.branch.active || profile?.id !== match.profileId || (located && !deviceAllowsEmployee(located.device, employee))) {
        throw app.httpErrors.conflict('El registro cambió. Intenta de nuevo.');
      }
      const now = new Date();
      const branch = branchForGps(located?.fixedBranch ?? employee.branch);
      const gpsCtx = await resolveGpsContext(tx, employee, located?.device.locationMode ?? null);
      const history = await tx.punch.findMany({ where: { companyId, employeeId: employee.id, status: { not: 'REJECTED' },
        offlineCapturedAt: null, at: { gte: new Date(now.getTime() - 60 * 60_000), lte: now } },
        select: { at: true, lat: true, lng: true, accuracy: true, type: true, status: true } });
      if (history.some((item) => now.getTime() - item.at.getTime() < 120_000)) throw app.httpErrors.conflict('Ya hay una checada reciente. Espera antes de intentar otra.');
      const details = await tx.company.findUnique({ where: { id: companyId }, select: { timezone: true } });
      if (!details) throw app.httpErrors.notFound('Empresa no disponible');
      const local = localClock(details.timezone);
      const day = local(now).date;
      const today = await tx.punch.findMany({ where: { companyId, employeeId: employee.id, status: { not: 'REJECTED' }, ...punchTimes({ start: day, end: day }) },
        select: { type: true, status: true, at: true, offlineCapturedAt: true } });
      const type = suggestNextPunchType(today.map((item) => ({ ...item, effectiveAt: item.offlineCapturedAt ?? item.at }))
        .filter((item) => item.effectiveAt <= now && local(item.effectiveAt).date === day)
        .sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime()));
      const gps = evaluatePunchGeofence({ ...req.body, type, now, branch, requireBranch: Boolean(located?.fixedBranch),
        workMode: gpsCtx.effectiveWorkMode, allowedBranches: gpsCtx.allowedBranches, fakeGpsHeuristics: gpsCtx.fakeGpsHeuristics,
        recentPunches: history.flatMap(({ lat, lng, accuracy, ...item }) => lat !== null && lng !== null
          ? [{ ...item, lat: lat.toNumber(), lng: lng.toNumber(), ...(accuracy !== null && { accuracy }) }] : []) });
      if (gps.status === 'REJECTED') throw app.httpErrors.forbidden(gps.reason === 'LOW_GPS_ACCURACY'
        ? 'La ubicación es poco precisa. Activa el GPS y vuelve a intentar.' : 'No se pudo validar la ubicación en la sucursal.');
      const needsReview = gps.status === 'REVIEW';
      const reviewPhoto = needsReview ? Uint8Array.from(biometrics.vault.sealReviewPhoto({ companyId, employeeId: employee.id }, photo)) : null;
      const created = await tx.punch.create({ data: { companyId, employeeId: employee.id, branchId: branch.id,
        deviceId: located?.device.id ?? null, offlineId: req.body.attemptId ?? null, type, at: now, lat: req.body.lat, lng: req.body.lng, accuracy: req.body.accuracy,
        distanceM: gps.distanceM, status: needsReview ? 'REVIEW' : 'OK',
        reason: gps.reason,
        reviewPhoto: null, faceScore: match.score, livenessScore: Math.min(sample.live, sample.real) } });
      if (located) await tx.device.update({ where: { id: located.device.id }, data: { lastSeenAt: now } });
      await tx.outboxEvent.create({ data: { companyId, type: 'punch.recorded', payload: { punchId: created.id, employeeId: employee.id, status: created.status } } });
      return { created, reviewPhoto, employeeName: employee.name, employeeNumber: employee.number, branchName: branch.name };
    }, { isolationLevel: 'Serializable' }); } catch (error) {
      if (req.body.attemptId && error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        const duplicate = await findAttempt(db);
        if (duplicate) return reply.code(200).header('Cache-Control', 'no-store').send(duplicate);
      }
      throw error;
    }
    if ('duplicate' in row && row.duplicate) return reply.code(200).header('Cache-Control', 'no-store').send(row.duplicate);
    if (row.reviewPhoto) rememberReviewImage(companyId, row.created.id, row.reviewPhoto);
    return reply.code(201).header('Cache-Control', 'no-store').send({ ...formatPunch(row.created),
      employeeName: row.employeeName, employeeNumber: row.employeeNumber, branchName: row.branchName });
  });

  app.post('/punches', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { body: CreatePunchRequestSchema, response: { 200: PunchSchema, 201: PunchSchema } },
    preHandler: authenticatePunch,
  }, async (req, reply) => {
    const { type: requestedType, automatic, lat, lng, accuracy, employeeNumber, clientSiteId, note,
      offlineCapturedAt, faceProof, offlineFaceProof, pin } = req.body;
    const offlineId = req.body.offlineId ?? (offlineCapturedAt
      ? createHash('sha256').update(JSON.stringify([offlineCapturedAt, requestedType, lat, lng, accuracy, clientSiteId, note]))
        .digest('hex').slice(0, 32).replace(/^(\w{8})(\w{4})(\w{4})(\w{4})(\w{12})$/, '$1-$2-$3-$4-$5')
      : undefined);
    const isVisit = requestedType === 'VISIT_IN' || requestedType === 'VISIT_OUT';
    if (!isVisit && (clientSiteId || note)) throw app.httpErrors.badRequest('El cliente y la nota requieren una checada de visita');
    const location = { type: requestedType, lat, lng, accuracy };
    const isDevice = req.headers['x-device-token'] !== undefined;
    const isPin = Boolean(pin);
    // Con PIN, el equipo identifica al empleado por el número; sin PIN reconoce la cara entre todos.
    const claimedNumber = employeeNumber ?? (isDevice ? pin : undefined);
    const isDevice1toN = isDevice && !employeeNumber && !isPin;
    if (offlineFaceProof && (!isDevice1toN || !biometrics)) {
      throw app.httpErrors.badRequest('Este flujo requiere un dispositivo vinculado y verificación facial');
    }
    if (automatic && !(isPin ? isDevice : isDevice1toN && biometrics)) {
      throw app.httpErrors.badRequest('Este flujo requiere un dispositivo vinculado y verificación facial');
    }
    const pinKey = isPin ? (isDevice ? `device:${createHash('sha256').update(String(req.headers['x-device-token'])).digest('hex')}` : `user:${req.user.sub}`) : '';
    if (isPin && pinLocked(pinKey)) {
      throw app.httpErrors.tooManyRequests('Demasiados intentos con PIN. Espera 10 minutos o pide ayuda a RH');
    }
    if (automatic && (!offlineId || isVisit)) throw app.httpErrors.badRequest('La checada automática requiere un identificador válido');

    async function priorPunch(tx: Prisma.TransactionClient) {
      if (!offlineId) return null;
      let companyId: string;
      let deviceId: string | undefined;
      let employeeId: string | undefined;
      if (isDevice) {
        const { device } = await locateDevice(tx, req);
        companyId = device.companyId;
        deviceId = device.id;
      } else {
        const { employee } = await locateEmployee(tx, req);
        companyId = employee.companyId;
        employeeId = employee.id;
      }
      const row = await tx.punch.findUnique({ where: { companyId_offlineId: { companyId, offlineId } } });
      if (!row) return null;
      if ((deviceId && row.deviceId !== deviceId) || (employeeId && (row.employeeId !== employeeId || row.deviceId !== null)) ||
          row.lat?.toNumber() !== lat || row.lng?.toNumber() !== lng || row.accuracy !== accuracy ||
          row.clientSiteId !== (clientSiteId ?? null) || row.note !== (note ?? null) ||
          (!automatic && row.type !== requestedType) ||
          (row.offlineCapturedAt && offlineCapturedAt && row.offlineCapturedAt.getTime() !== Date.parse(offlineCapturedAt))) {
        throw app.httpErrors.conflict('El identificador de checada ya se usó con otros datos o en otro dispositivo.');
      }
      const [employee, branch, site] = await Promise.all([
        tx.employee.findFirst({ where: { id: row.employeeId, companyId: row.companyId }, select: { name: true, number: true } }),
        tx.branch.findFirst({ where: { id: row.branchId, companyId: row.companyId }, select: { name: true } }),
        row.clientSiteId ? tx.clientSite.findFirst({ where: { id: row.clientSiteId, companyId: row.companyId }, select: { name: true } }) : null,
      ]);
      if (claimedNumber && employee?.number !== claimedNumber) {
        throw app.httpErrors.conflict('El identificador de checada ya se usó para otro empleado.');
      }
      return { ...formatPunch(row),
        ...(employee && { employeeName: employee.name, employeeNumber: employee.number }),
        ...(branch && { branchName: branch.name }), ...(site && { clientSiteName: site.name }) };
    }
    const prior = await priorPunch(db);
    if (prior) return reply.code(200).send(prior);

    let verifiedChallenge: { id: string; subject: string; companyId: string; employeeId: string | null } | undefined;
    let frontJpeg: Buffer | undefined;
    let face: { profileId: string; employeeId: string; subject: string; result: FaceDecision } | undefined;
    if (biometrics && !isPin && (!offlineCapturedAt || offlineFaceProof)) {
      if (isDevice1toN) {
        const proof = faceProof ?? offlineFaceProof;
        if (!proof) throw app.httpErrors.badRequest('Completa la verificación facial');
        const located = await locateDevice(db, req);
        const device = located.device;
        const subject = located.subject;
        if (faceProof) {
          verifiedChallenge = { id: faceProof.challengeId, companyId: device.companyId, subject, employeeId: null };
          const challenge = await db.faceChallenge.findFirst({
            where: { ...verifiedChallenge, expiresAt: { gt: new Date() } }, select: { id: true },
          });
          if (!challenge) {
            const received = await priorPunch(db);
            if (received) return reply.code(200).send(received);
            throw app.httpErrors.conflict('El reto facial caducó o ya se usó. Inicia uno nuevo');
          }
        }
        const frameBuffers = proof.frames.map((image) => Buffer.from(image, 'base64'));
        frontJpeg = frameBuffers[0];
        let samples;
        try {
          samples = await biometrics.analyzer.analyze(frameBuffers);
        } catch {
          throw app.httpErrors.serviceUnavailable('No se pudo completar el análisis facial. Intenta de nuevo');
        }
        req.log.info({ face: faceReadings(samples) }, 'lectura facial de tres tomas');
        const [front, second, returned] = samples;
        if (!front || !second || !returned) {
          throw app.httpErrors.badRequest('No se pudo confirmar la presencia. Mira de frente con buena luz e intenta otra vez');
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
        const match = identifyFace1toN([front, second, returned], candidates, stationPresencePolicy);
        if (match.kind === 'LIVENESS_FAILED') {
          throw app.httpErrors.badRequest('No se pudo confirmar la presencia. Mira de frente con buena luz e intenta otra vez');
        }
        if (match.kind === 'AMBIGUOUS') {
          throw app.httpErrors.conflict('Hay rostros con una coincidencia similar. Intenta con mejor luz o pide ayuda a RH');
        }
        if (match.kind === 'NO_MATCH') {
          throw app.httpErrors.conflict('No se identificó tu rostro. Acércate a la cámara o pide a RH que revise tu registro facial');
        }
        const matchedEmployee = allowedEmployees.get(match.employeeId);
        if (!matchedEmployee) throw app.httpErrors.notFound('Empleado o sucursal no disponibles');
        face = { profileId: match.profileId, employeeId: match.employeeId, subject, result: match.decision };
      } else {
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
          verifiedChallenge = { id: faceProof.challengeId, ...owner, subject };
          const challenge = await db.faceChallenge.findFirst({
            where: { ...verifiedChallenge, profileId: profile.id, expiresAt: { gt: new Date() } }, select: { id: true },
          });
          if (!challenge) {
            const received = await priorPunch(db);
            if (received) return reply.code(200).send(received);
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
          req.log.info({ face: faceReadings(samples) }, 'lectura facial de tres tomas');
          const [front, second, returned] = samples;
          const result = front && second && returned
            ? verifyFace([front, second, returned], biometrics.vault.open({ ...owner, model: faceModel }, profile.sealed), stationPresencePolicy)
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
          const received = await priorPunch(tx);
          if (received) return { row: received, duplicate: true };
          const { employee, deviceId, deviceMode, fixedBranch, subject } = await locateEmployee(tx, req, claimedNumber, face?.employeeId);
          if (isPin && (!employee.pinEnabled || employee.number !== pin)) {
            throw app.httpErrors.forbidden('PIN incorrecto o sin permiso para checar con PIN. Pide ayuda a RH');
          }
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
            if (deviceId ? !offlineFaceProof : !gpsCtx.offlineQueue) {
              throw app.httpErrors.forbidden('La checada sin conexión no está habilitada para este acceso');
            }
            const captured = Date.parse(offlineCapturedAt);
            if (captured > now.getTime() + 5 * 60_000) {
              throw app.httpErrors.badRequest('La fecha de esta checada está en el futuro. Consulta a RH');
            }
          }
          if (face) {
            const activeProfile = await tx.faceProfile.findUnique({
              where: { employeeId: employee.id, companyId: employee.companyId }, select: { id: true },
            });
            if (face.employeeId !== employee.id || face.subject !== subject || activeProfile?.id !== face.profileId) {
              throw app.httpErrors.conflict('El registro facial cambió. Inicia otro intento');
            }
          }
          if (verifiedChallenge && (await tx.faceChallenge.deleteMany({
            where: verifiedChallenge,
          })).count !== 1) throw app.httpErrors.conflict('El reto facial ya se usó. Inicia uno nuevo');

          let type: PunchType = requestedType;
          if (automatic) {
            const effectiveAt = offlineCapturedAt ? new Date(offlineCapturedAt) : now;
            const company = await tx.company.findUnique({ where: { id: employee.companyId }, select: { timezone: true } });
            if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
            const local = localClock(company.timezone);
            const date = local(effectiveAt).date;
            const dayPunches = await tx.punch.findMany({
              where: { companyId: employee.companyId, employeeId: employee.id, status: { not: 'REJECTED' },
                ...punchTimes({ start: date, end: date }) },
              select: { type: true, status: true, at: true, offlineCapturedAt: true },
            });
            type = suggestNextPunchType(dayPunches
              .map((row) => ({ ...row, effectiveAt: row.offlineCapturedAt ?? row.at }))
              .filter((row) => row.effectiveAt <= effectiveAt && local(row.effectiveAt).date === date)
              .sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime()));
          }
          const history = offlineCapturedAt ? [] : await tx.punch.findMany({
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
          if (automatic && gps.status !== 'REJECTED' && history.some((row) => now.getTime() - row.at.getTime() < 120_000)) {
            gps.status = 'REJECTED';
            gps.reason = 'DUPLICATE_PUNCH';
          }
          let result = { ...gps, faceScore: null as number | null, livenessScore: null as number | null };
          if (gps.status !== 'REJECTED') {
            if (isPin) {
              // Sin cara que comparar: manda la ubicación. RH ve en la lista que fue con PIN.
              result = { ...result };
            } else if (offlineCapturedAt && face) {
              result = { ...result, status: face.result.status === 'OK' ? gps.status : 'REJECTED',
                reason: face.result.status === 'OK' ? gps.reason : face.result.reason,
                faceScore: face.result.score, livenessScore: face.result.liveness };
            } else if (biometrics && !offlineCapturedAt) {
              if (!face) {
                throw app.httpErrors.conflict('La identidad cambió o aún no está verificada. Inicia otro reto facial');
              }
              result = {
                distanceM: gps.distanceM,
                status: face.result.status === 'OK' ? gps.status : 'REJECTED',
                reason: gps.status === 'REVIEW' && face.result.status === 'OK' ? gps.reason : face.result.reason,
                faceScore: face.result.score,
                livenessScore: face.result.liveness,
              };
            } else {
              result = {
                ...result,
                status: 'REVIEW',
                // Sin conexión no hay rostro que comparar: solo llega aquí un empleado con sesión y RH decide.
                reason: gps.status === 'REVIEW' ? gps.reason : offlineCapturedAt ? 'OFFLINE_SYNC' : 'BIOMETRY_PENDING',
              };
            }
          }
          const sealedReviewPhoto = result.status === 'REVIEW' && biometrics && frontJpeg
            ? Uint8Array.from(biometrics.vault.sealReviewPhoto({ companyId: employee.companyId, employeeId: employee.id }, frontJpeg))
            : null;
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
              reviewPhoto: null,
              method: isPin ? 'PIN' : biometrics ? 'FACE' : 'GPS',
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
          return { row: receipt(row), duplicate: false, reviewImage: sealedReviewPhoto };
        }, { isolationLevel: 'Serializable' });
        if ('reviewImage' in punch && punch.reviewImage) {
          rememberReviewImage(punch.row.companyId, punch.row.id, punch.reviewImage);
          punch.row.hasReviewPhoto = true;
        }
        if (isPin) pinFailures.delete(pinKey);
        return reply.code(punch.duplicate ? 200 : 201).send(punch.row);
      } catch (error) {
        // Un PIN que no existe o no está habilitado cuenta como intento fallido.
        if (isPin && [403, 404].includes((error as { statusCode?: number }).statusCode ?? 0)) pinFailed(pinKey);
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || (error.code !== 'P2034' && !(offlineId && error.code === 'P2002'))) throw error;
        if (attempt === 3) throw app.httpErrors.serviceUnavailable('No se pudo registrar la checada. Intenta de nuevo');
      }
    }
  });
};
