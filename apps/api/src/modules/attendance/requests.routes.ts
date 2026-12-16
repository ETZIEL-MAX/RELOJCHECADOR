import { CORRECTION_WINDOW_DAYS, CreateCorrectionSchema, CreateLeaveSchema, DecisionSchema, CorrectionSchema, LeaveSchema, RequestStatusSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';

const idParams = z.object({ id: z.uuid() });
const listQuery = z.object({ status: RequestStatusSchema.optional() });
const MAX_LEAVE_DAYS = 62;
/** RH y el administrador capturan a nombre de los trabajadores. */
const isHr = (role: string) => role === 'HR' || role === 'ADMIN';

const dto = (row: { at?: Date; createdAt: Date; decidedAt: Date | null; [key: string]: unknown }, names: Map<string, string>) => ({
  ...row, employeeName: names.get(String(row.employeeId)), at: row.at?.toISOString(),
  createdAt: row.createdAt.toISOString(), decidedAt: row.decidedAt?.toISOString() ?? null,
});

/**
 * Solicitudes del trabajador: corregir una checada (plazo de 15 días) y registrar incidencias de varios días.
 * Nada se edita: aprobar una corrección agrega una checada nueva marcada CORRECTION y todo queda en la bitácora.
 */
export const requestRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  const anyone = [app.authenticate];

  /** Trabajador de la sesión (teléfono o tablet con su usuario) o, para RH, el que indique `employeeId`. */
  async function target(req: { user: { sub: string; companyId: string; role: string; cv?: number | undefined } }, employeeId?: string) {
    const { companyId, sub, role } = req.user;
    if (isHr(role)) {
      if (!employeeId) throw app.httpErrors.badRequest('Indica el empleado');
      const employee = await db.employee.findFirst({ where: { id: employeeId, companyId, active: true } });
      if (!employee) throw app.httpErrors.notFound('Empleado no encontrado');
      return employee;
    }
    if (role !== 'EMPLOYEE') throw app.httpErrors.forbidden('Solo el trabajador o RH pueden hacer esta solicitud');
    const user = await db.user.findFirst({ where: { id: sub, companyId, active: true, role: 'EMPLOYEE', credentialVersion: req.user.cv ?? 0 }, select: { employeeId: true } });
    const employee = user?.employeeId ? await db.employee.findFirst({ where: { id: user.employeeId, companyId, active: true } }) : null;
    if (!employee) throw app.httpErrors.unauthorized('Tu sesión ya no es válida');
    return employee;
  }

  async function names(companyId: string, ids: string[]) {
    const rows = await db.employee.findMany({ where: { companyId, id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  // ── Correcciones de checada ──
  app.post('/corrections', { preHandler: anyone, schema: { body: CreateCorrectionSchema, response: { 201: CorrectionSchema } } }, async (req, reply) => {
    const employee = await target(req, req.body.employeeId);
    const at = new Date(req.body.at);
    const now = Date.now();
    if (at.getTime() > now + 60_000) throw app.httpErrors.badRequest('La hora no puede ser futura');
    if (!isHr(req.user.role) && at.getTime() < now - CORRECTION_WINDOW_DAYS * 86_400_000) {
      throw app.httpErrors.badRequest(`Solo puedes pedir correcciones de los últimos ${CORRECTION_WINDOW_DAYS} días`);
    }
    const row = await db.$transaction(async (tx) => {
      const created = await tx.punchCorrection.create({
        data: { companyId: req.user.companyId, employeeId: employee.id, at, type: req.body.type, kind: req.body.kind, note: req.body.note, requestedBy: req.user.sub },
      });
      await tx.auditLog.create({
        data: { companyId: req.user.companyId, actorId: req.user.sub, ip: req.ip, action: 'correction.requested', entity: 'PunchCorrection', entityId: created.id, data: { employeeId: employee.id, at: req.body.at, type: req.body.type, kind: req.body.kind } },
      });
      return created;
    });
    return reply.code(201).send(dto(row, new Map([[employee.id, employee.name]])) as never);
  });

  app.get('/corrections/mine', { preHandler: anyone, schema: { response: { 200: CorrectionSchema.array() } } }, async (req) => {
    const employee = await target(isHr(req.user.role) ? { ...req, user: { ...req.user, role: 'EMPLOYEE' } } : req);
    const rows = await db.punchCorrection.findMany({ where: { companyId: req.user.companyId, employeeId: employee.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map((row) => dto(row, new Map())) as never;
  });

  app.get('/corrections', { preHandler: hr, schema: { querystring: listQuery, response: { 200: CorrectionSchema.array() } } }, async (req) => {
    const rows = await db.punchCorrection.findMany({
      where: { companyId: req.user.companyId, ...(req.query.status && { status: req.query.status }) }, orderBy: { createdAt: 'desc' }, take: 200,
    });
    const map = await names(req.user.companyId, rows.map((row) => row.employeeId));
    return rows.map((row) => dto(row, map)) as never;
  });

  app.patch('/corrections/:id/decision', { preHandler: hr, schema: { params: idParams, body: DecisionSchema, response: { 200: CorrectionSchema } } }, async (req) => {
    const { companyId, sub } = req.user;
    const { status, note } = req.body;
    try {
      const row = await db.$transaction(async (tx) => {
        const request = await tx.punchCorrection.findFirst({ where: { id: req.params.id, companyId, status: 'PENDING' } });
        if (!request) throw app.httpErrors.notFound('Solicitud pendiente no encontrada');
        let punchId: string | null = null;
        if (status === 'APPROVED') {
          const employee = await tx.employee.findFirstOrThrow({ where: { id: request.employeeId, companyId } });
          const punch = await tx.punch.create({
            data: {
              companyId, employeeId: employee.id, branchId: employee.branchId, type: request.type, at: request.at, status: 'OK',
              method: 'CORRECTION', reason: 'CORRECTION', note: `Corrección ${request.id}: ${request.note}`.slice(0, 500),
            },
          });
          punchId = punch.id;
        }
        const updated = await tx.punchCorrection.update({ where: { id: request.id }, data: { status, decidedAt: new Date(), decidedBy: sub, decisionNote: note, punchId } });
        await tx.auditLog.create({
          data: { companyId, actorId: sub, ip: req.ip, action: `correction.${status === 'APPROVED' ? 'approved' : 'rejected'}`, entity: 'PunchCorrection', entityId: request.id, data: { note, punchId, employeeId: request.employeeId } },
        });
        return updated;
      });
      return dto(row, await names(companyId, [row.employeeId])) as never;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw app.httpErrors.notFound('Solicitud no encontrada');
      throw error;
    }
  });

  // ── Incidencias de uno o varios días ──
  app.post('/leaves', { preHandler: anyone, schema: { body: CreateLeaveSchema, response: { 201: LeaveSchema } } }, async (req, reply) => {
    const employee = await target(req, req.body.employeeId);
    const { start, end } = req.body;
    if (end < start) throw app.httpErrors.badRequest('La fecha final es anterior a la inicial');
    if ((Date.parse(end) - Date.parse(start)) / 86_400_000 + 1 > MAX_LEAVE_DAYS) throw app.httpErrors.badRequest(`Máximo ${MAX_LEAVE_DAYS} días por registro`);
    const byHr = isHr(req.user.role);
    const row = await db.$transaction(async (tx) => {
      const created = await tx.leaveRecord.create({
        data: {
          companyId: req.user.companyId, employeeId: employee.id, kind: req.body.kind, start, end, note: req.body.note ?? null, requestedBy: req.user.sub,
          // Lo que captura RH queda aprobado al instante, igual que el teletrabajo (el trabajador solo lo registra);
          // lo demás que pide el trabajador espera a RH.
          ...((byHr || req.body.kind === 'TELEWORK') && { status: 'APPROVED' as const, decidedAt: new Date(), decidedBy: req.user.sub, decisionNote: byHr ? 'Capturado por RH' : 'Registrado por el trabajador' }),
        },
      });
      await tx.auditLog.create({
        data: { companyId: req.user.companyId, actorId: req.user.sub, ip: req.ip, action: byHr ? 'leave.recorded' : 'leave.requested', entity: 'LeaveRecord', entityId: created.id, data: { employeeId: employee.id, kind: req.body.kind, start, end } },
      });
      return created;
    });
    return reply.code(201).send(dto(row, new Map([[employee.id, employee.name]])) as never);
  });

  app.get('/leaves/mine', { preHandler: anyone, schema: { response: { 200: LeaveSchema.array() } } }, async (req) => {
    const employee = await target(isHr(req.user.role) ? { ...req, user: { ...req.user, role: 'EMPLOYEE' } } : req);
    const rows = await db.leaveRecord.findMany({ where: { companyId: req.user.companyId, employeeId: employee.id }, orderBy: { start: 'desc' }, take: 50 });
    return rows.map((row) => dto(row, new Map())) as never;
  });

  app.get('/leaves', { preHandler: hr, schema: { querystring: listQuery, response: { 200: LeaveSchema.array() } } }, async (req) => {
    const rows = await db.leaveRecord.findMany({
      where: { companyId: req.user.companyId, ...(req.query.status && { status: req.query.status }) }, orderBy: { start: 'desc' }, take: 200,
    });
    const map = await names(req.user.companyId, rows.map((row) => row.employeeId));
    return rows.map((row) => dto(row, map)) as never;
  });

  app.patch('/leaves/:id/decision', { preHandler: hr, schema: { params: idParams, body: DecisionSchema, response: { 200: LeaveSchema } } }, async (req) => {
    const { companyId, sub } = req.user;
    const row = await db.$transaction(async (tx) => {
      const request = await tx.leaveRecord.findFirst({ where: { id: req.params.id, companyId, status: 'PENDING' } });
      if (!request) throw app.httpErrors.notFound('Solicitud pendiente no encontrada');
      const updated = await tx.leaveRecord.update({ where: { id: request.id }, data: { status: req.body.status, decidedAt: new Date(), decidedBy: sub, decisionNote: req.body.note } });
      await tx.auditLog.create({
        data: { companyId, actorId: sub, ip: req.ip, action: `leave.${req.body.status === 'APPROVED' ? 'approved' : 'rejected'}`, entity: 'LeaveRecord', entityId: request.id, data: { note: req.body.note, employeeId: request.employeeId } },
      });
      return updated;
    });
    return dto(row, await names(companyId, [row.employeeId])) as never;
  });
};
