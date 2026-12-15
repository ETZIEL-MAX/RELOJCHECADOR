import { RulesAcceptancesSchema, RulesSchema, UpdateRulesSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { PrismaClient } from '../../db.js';

const MAX_PDF_BYTES = 5 * 1024 * 1024;

/** Quita los saltos de línea de más y recorta; el reglamento se guarda tal cual lo escribió RH. */
const clean = (text: string) => text.replace(/\r\n/g, '\n').trim();

export const rulesRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const hr = [app.authenticate, app.requireRole('HR')];

  /** Empleado de la sesión (null si quien consulta es RH u otro rol sin empleado). */
  async function sessionEmployeeId(userId: string, companyId: string) {
    const user = await db.user.findFirst({ where: { id: userId, companyId, role: 'EMPLOYEE', active: true }, select: { employeeId: true } });
    return user?.employeeId ?? null;
  }

  app.get('/rules', {
    preHandler: app.authenticate,
    schema: { response: { 200: RulesSchema.nullable() } },
  }, async (req, reply) => {
    const { companyId, sub } = req.user;
    // El servidor de pruebas en memoria no trae esta tabla: ahí simplemente no hay reglamento.
    const rules = await db.companyRules?.findUnique?.({ where: { companyId }, select: { version: true, text: true, updatedAt: true, pdf: true } });
    if (!rules) return reply.header('Cache-Control', 'no-store').send(null);
    const employeeId = await sessionEmployeeId(sub, companyId);
    const acceptance = employeeId
      ? await db.rulesAcceptance.findUnique({ where: { companyId_employeeId: { companyId, employeeId } }, select: { version: true } })
      : undefined;
    return reply.header('Cache-Control', 'no-store').send({
      version: rules.version, text: rules.text, hasPdf: rules.pdf !== null, updatedAt: rules.updatedAt.toISOString(),
      accepted: employeeId ? acceptance?.version === rules.version : null,
    });
  });

  app.put('/rules', {
    preHandler: hr, bodyLimit: 8_000_000,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { body: UpdateRulesSchema, response: { 200: RulesSchema } },
  }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    const text = clean(req.body.text);
    let pdf: Uint8Array<ArrayBuffer> | null | undefined;
    if (req.body.pdf !== undefined) {
      pdf = Uint8Array.from(Buffer.from(req.body.pdf, 'base64'));
      if (pdf.length > MAX_PDF_BYTES) throw app.httpErrors.payloadTooLarge('El PDF pesa más de 5 MB');
      if (Buffer.from(pdf.subarray(0, 5)).toString('latin1') !== '%PDF-') throw app.httpErrors.badRequest('El archivo no es un PDF');
    } else if (req.body.removePdf) pdf = null;
    const saved = await db.$transaction(async (tx) => {
      const current = await tx.companyRules.findUnique({ where: { companyId }, select: { version: true } });
      const row = current
        ? await tx.companyRules.update({ where: { companyId }, data: { text, version: current.version + 1, ...(pdf !== undefined && { pdf }) } })
        : await tx.companyRules.create({ data: { companyId, text, version: 1, ...(pdf !== undefined && { pdf }) } });
      await tx.auditLog.create({
        data: { companyId, actorId, ip: req.ip, action: 'company.rules_updated', entity: 'Company', entityId: companyId, data: { version: row.version } },
      });
      return row;
    });
    return reply.header('Cache-Control', 'no-store').send({
      version: saved.version, text: saved.text, hasPdf: saved.pdf !== null, updatedAt: saved.updatedAt.toISOString(), accepted: null,
    });
  });

  app.get('/rules/pdf', { preHandler: app.authenticate }, async (req, reply) => {
    const rules = await db.companyRules.findUnique({ where: { companyId: req.user.companyId }, select: { pdf: true } });
    if (!rules?.pdf) throw app.httpErrors.notFound('La empresa no subió un PDF');
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'inline; filename="reglamento.pdf"')
      .header('Cache-Control', 'no-store').send(Buffer.from(rules.pdf));
  });

  app.post('/rules/accept', {
    preHandler: app.authenticate,
    schema: { response: { 200: RulesSchema } },
  }, async (req, reply) => {
    const { companyId } = req.user;
    const employeeId = await sessionEmployeeId(req.user.sub, companyId);
    if (!employeeId) throw app.httpErrors.forbidden('Solo los empleados aceptan el reglamento');
    const rules = await db.companyRules.findUnique({ where: { companyId } });
    if (!rules) throw app.httpErrors.notFound('La empresa todavía no publicó su reglamento');
    await db.rulesAcceptance.upsert({
      where: { companyId_employeeId: { companyId, employeeId } },
      create: { companyId, employeeId, version: rules.version, ip: req.ip },
      update: { version: rules.version, acceptedAt: new Date(), ip: req.ip },
    });
    return reply.header('Cache-Control', 'no-store').send({
      version: rules.version, text: rules.text, hasPdf: rules.pdf !== null, updatedAt: rules.updatedAt.toISOString(), accepted: true,
    });
  });

  app.get('/rules/acceptances', {
    preHandler: hr,
    schema: { response: { 200: RulesAcceptancesSchema.nullable() } },
  }, async (req, reply) => {
    const { companyId } = req.user;
    const rules = await db.companyRules.findUnique({ where: { companyId }, select: { version: true } });
    if (!rules) return reply.send(null);
    const [employees, accepted] = await Promise.all([
      db.employee.findMany({ where: { companyId, active: true }, orderBy: { number: 'asc' }, select: { id: true, number: true, name: true } }),
      db.rulesAcceptance.findMany({ where: { companyId, version: rules.version }, select: { employeeId: true, acceptedAt: true } }),
    ]);
    const byEmployee = new Map(accepted.map((row) => [row.employeeId, row.acceptedAt]));
    return reply.header('Cache-Control', 'no-store').send({
      version: rules.version,
      employees: employees.map((e) => ({
        employeeId: e.id, number: e.number, name: e.name,
        accepted: byEmployee.has(e.id), acceptedAt: byEmployee.get(e.id)?.toISOString() ?? null,
      })),
    });
  });
};
