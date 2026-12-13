import { CreatePunchRequestSchema, PunchSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { candidateTimes, localClock, rangeSchema, type PeriodRange } from '../../period-range.js';
import { hashDeviceToken } from '../auth/device-token.js';
import { buildPunchesWorkbook } from '../reports/excel.js';
import { evaluatePunchGeofence } from './geofence.js';

export const punchRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const reviewers = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];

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
    preHandler: async (req, reply) => {
      if (req.headers['x-device-token'] === undefined) await app.authenticate(req, reply);
    },
  }, async (req, reply) => {
    const { type, lat, lng, accuracy, employeeNumber } = req.body;
    const deviceToken = req.headers['x-device-token'];

    // El aislamiento serializable impide aceptar dos registros simultáneos
    // que hayan leído el mismo historial del empleado.
    for (let attempt = 1; ; attempt++) {
      try {
        const punch = await db.$transaction(async (tx) => {
          let employee;
          let deviceId: string | null = null;
          if (deviceToken !== undefined) {
            if (req.headers.authorization || typeof deviceToken !== 'string' ||
                !/^[A-Za-z0-9_-]{43}$/.test(deviceToken)) {
              throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
            }
            const device = await tx.device.findUnique({
              where: { tokenHash: hashDeviceToken(deviceToken), active: true },
            });
            if (!device) throw app.httpErrors.unauthorized('Credencial de dispositivo inválida');
            if (!employeeNumber) throw app.httpErrors.badRequest('Indica el número de empleado');
            employee = await tx.employee.findFirst({
              where: { companyId: device.companyId, branchId: device.branchId, number: employeeNumber, active: true },
              include: { branch: true },
            });
            deviceId = device.id;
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
          }
          if (!employee || !employee.branch.active || employee.companyId !== employee.branch.companyId) {
            throw app.httpErrors.notFound('Empleado o sucursal no disponibles');
          }

          const now = new Date();
          const branch = {
            ...employee.branch,
            lat: employee.branch.lat.toNumber(),
            lng: employee.branch.lng.toNumber(),
          };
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
          const result = gps.status === 'OK'
            ? { ...gps, status: 'REVIEW' as const, reason: 'BIOMETRY_PENDING' }
            : gps;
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
