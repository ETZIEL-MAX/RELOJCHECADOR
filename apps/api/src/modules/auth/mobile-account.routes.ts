import { IssueMobileAccountSchema, IssuedMobileAccountSchema, MobileAccountSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { hashPassword } from './password.js';

const params = z.object({ id: z.uuid() });
const select = { email: true, temporaryPasswordExpiresAt: true } as const;
const dto = (row: { email: string; temporaryPasswordExpiresAt: Date | null }) => ({
  email: row.email,
  temporaryPasswordExpiresAt: row.temporaryPasswordExpiresAt?.toISOString() ?? null,
});

export const mobileAccountRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  app.get('/employees/:id/mobile-account', {
    preHandler: hr,
    schema: { params, response: { 200: MobileAccountSchema.nullable() } },
  }, async (req, reply) => {
    const row = await db.user.findFirst({
      where: { companyId: req.user.companyId, role: 'EMPLOYEE', employeeId: req.params.id },
      select,
    });
    return reply.header('Cache-Control', 'no-store').send(row ? dto(row) : null);
  });

  app.post('/employees/:id/mobile-account', {
    preHandler: hr,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { params, body: IssueMobileAccountSchema, response: { 200: IssuedMobileAccountSchema } },
  }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    const employeeId = req.params.id;
    const { email, reissue } = req.body;
    const temporaryPassword = randomBytes(18).toString('base64url');
    const passwordHash = await hashPassword(temporaryPassword);
    const temporaryPasswordExpiresAt = new Date(Date.now() + 86_400_000);
    try {
      const row = await db.$transaction(async (tx) => {
        const employee = await tx.employee.findFirst({ where: { id: employeeId, companyId, active: true } });
        if (!employee) throw app.httpErrors.notFound('Empleado activo no encontrado');
        const existing = await tx.user.findFirst({ where: { employeeId, companyId, role: 'EMPLOYEE' } });
        if (reissue !== Boolean(existing)) {
          throw app.httpErrors.conflict(reissue ? 'No hay una cuenta para restablecer' : 'Este empleado ya tiene una cuenta');
        }
        const data = { email, name: employee.name, passwordHash, temporaryPasswordExpiresAt };
        const account = existing
          ? await tx.user.update({
            where: { id: existing.id, credentialVersion: existing.credentialVersion },
            data: { ...data, credentialVersion: { increment: 1 } },
            select,
          })
          : await tx.user.create({ data: { ...data, companyId, employeeId, role: 'EMPLOYEE' }, select });
        await tx.auditLog.create({
          data: {
            companyId, actorId, action: reissue ? 'employee.mobile_account_reset' : 'employee.mobile_account_created',
            entity: 'Employee', entityId: employeeId,
          },
        });
        return account;
      });
      return reply.header('Cache-Control', 'no-store').send({ ...dto(row), temporaryPassword });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw app.httpErrors.conflict('El correo o la cuenta ya están registrados');
        if (error.code === 'P2025') throw app.httpErrors.conflict('La cuenta cambió. Vuelve a cargarla');
      }
      throw error;
    }
  });
};
