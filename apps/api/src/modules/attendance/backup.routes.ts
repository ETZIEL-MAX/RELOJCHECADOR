import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { backupDirectory, backupKey, backupName, createEncryptedBackup, listBackups } from '../../backup.js';
import type { PrismaClient } from '../../db.js';
import { sqlitePath } from '../../sqlite-file.js';

/** Respaldos cifrados: RH los hace y baja; la clave solo la descarga el administrador (sin ella el respaldo no se puede abrir). */
export const backupRoutes: FastifyPluginAsyncZod<{ db: PrismaClient; databaseUrl: string }> = async (app, { db, databaseUrl }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  const admin = [app.authenticate, app.requireRole('ADMIN')];
  const audit = (req: { user: { companyId: string; sub: string }; ip: string }, action: string, data?: object) =>
    db.auditLog.create({ data: { companyId: req.user.companyId, actorId: req.user.sub, ip: req.ip, action, entity: 'Backup', ...(data && { data }) } });

  app.get('/backups', { preHandler: hr }, async (_req, reply) =>
    reply.header('Cache-Control', 'no-store').send(listBackups(backupDirectory(sqlitePath(databaseUrl)))));

  app.post('/backups', { preHandler: hr, config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
    const name = await createEncryptedBackup(sqlitePath(databaseUrl));
    await audit(req, 'backup.created', { name });
    return reply.code(201).send({ name });
  });

  app.get('/backups/key', { preHandler: admin }, async (req, reply) => {
    await audit(req, 'backup.key_downloaded');
    return reply.header('Cache-Control', 'no-store').send({ key: backupKey(sqlitePath(databaseUrl)).toString('base64url') });
  });

  app.get('/backups/:name', { preHandler: hr, schema: { params: z.object({ name: z.string().regex(backupName) }) } }, async (req, reply) => {
    const path = sqlitePath(databaseUrl);
    if (!listBackups(backupDirectory(path)).some((item) => item.name === req.params.name)) throw app.httpErrors.notFound('Respaldo no encontrado');
    await audit(req, 'backup.downloaded', { name: req.params.name });
    return reply.header('Cache-Control', 'no-store').header('Content-Disposition', `attachment; filename="${req.params.name}"`)
      .type('application/octet-stream').send(readFileSync(join(backupDirectory(path), req.params.name)));
  });
};
