import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { PrismaClient } from '../../db.js';
import { verifyChain } from './seal.js';

/** Comprobación de que las checadas no fueron alteradas (para auditorías y para entregar a la autoridad). */
export const integrityRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  app.get('/integrity/punches', { preHandler: [app.authenticate, app.requireRole('HR')] }, async (req) => {
    const report = await verifyChain(db);
    await db.auditLog.create({
      data: { companyId: req.user.companyId, actorId: req.user.sub, ip: req.ip, action: 'integrity.verified', entity: 'Punch', data: { ok: report.ok, total: report.total } },
    });
    return report;
  });
};
