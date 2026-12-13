import { CreateDeviceSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { generateDeviceToken } from './device-token.js';

const deviceFields = { id: true, name: true, locationMode: true, branchId: true, active: true, lastSeenAt: true } as const;
const createBody = CreateDeviceSchema.safeExtend({ branchId: z.uuid().nullable().optional() });

export const deviceRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const preHandler = [app.authenticate, app.requireRole('HR')];

  app.get('/devices', { preHandler }, async (req) =>
    db.device.findMany({
      where: { companyId: req.user.companyId },
      select: deviceFields,
      orderBy: { name: 'asc' },
    }),
  );

  app.post('/devices', { preHandler, schema: { body: createBody } }, async (req, reply) => {
    const companyId = req.user.companyId;
    const { locationMode, name, branchId } = req.body;
    let resolvedBranchId: string | null = null;
    if (branchId) {
      const branch = await db.branch.findFirst({ where: { id: branchId, companyId, active: true } });
      if (!branch) throw app.httpErrors.notFound('Sucursal no disponible');
      resolvedBranchId = branch.id;
    } else if (locationMode === 'FIXED') {
      throw app.httpErrors.badRequest('Un dispositivo fijo requiere sucursal');
    }
    const { token, tokenHash } = generateDeviceToken();
    const device = await db.device.create({
      data: { companyId, locationMode, branchId: resolvedBranchId, name, tokenHash },
      select: deviceFields,
    });
    return reply.code(201).header('Cache-Control', 'no-store').send({ device, token });
  });

  app.delete('/devices/:id', { preHandler, schema: { params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const result = await db.device.updateMany({
      where: { id: req.params.id, companyId: req.user.companyId },
      data: { active: false },
    });
    if (result.count === 0) throw app.httpErrors.notFound('Dispositivo no encontrado');
    return reply.code(204).send();
  });
};
