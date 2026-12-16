import {
  AccessKeySchema, IssueAccessKeySchema, IssuedAccessKeySchema, RedeemAccessKeySchema, RedeemedAccessSchema,
} from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import type { DirectoryClient, DirectoryKey } from '../../directory-client.js';
import type { OriginPolicy } from '../../origin-policy.js';
import { sessionCookie } from '../../plugins/auth.js';
import { accessKeyHash, generateAccessKey, generatePin, pinHash } from './access-key.js';
import type { AuthService } from './auth.service.js';
import { generateDeviceToken } from './device-token.js';
import { hashPassword } from './password.js';

/** Sesión del teléfono de un empleado: no vence (10 años). Se corta solo si RH revoca la clave o da de baja al empleado. */
const SESSION_DAYS = 3650;
const params = z.object({ id: z.uuid() });

export interface AccessRoutesOptions {
  db: PrismaClient;
  service: AuthService;
  production: boolean;
  allowedOrigins: OriginPolicy;
  /** Nombre de la empresa en el directorio del VPS (entra en la huella de cada clave). */
  company: string;
  publicUrl?: string | undefined;
  directory?: DirectoryClient | undefined;
}

/** Lista completa de claves vigentes tal como las necesita el directorio (solo huellas, nunca la clave). */
/** Horas que dura un enlace de acceso sin usarse. */
const LINK_HOURS = 48;
/** PIN equivocados que se permiten antes de anular el enlace. */
const MAX_PIN_FAILURES = 5;

export async function currentDirectoryKeys(db: PrismaClient, company: string): Promise<DirectoryKey[]> {
  void company;
  const rows = await db.accessKey.findMany({ where: { revokedAt: null }, orderBy: { createdAt: 'asc' } });
  return rows.map((row) => ({
    id: row.id, hash: row.keyHash, role: row.kind === 'EMPLOYEE' ? 'telefono' : 'tablet', label: row.label, branchId: row.branchId,
  }));
}

export const accessRoutes: FastifyPluginAsyncZod<AccessRoutesOptions> = async (app, { db, service, production, allowedOrigins, company, publicUrl, directory }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  const { name: cookieName, options: cookieOptions } = sessionCookie(production);

  async function publish() {
    if (!directory) return;
    try { await directory.publishKeys(await currentDirectoryKeys(db, company)); } catch (error) {
      app.log.warn({ err: error }, 'No se pudieron publicar las claves en el directorio; se reintentará');
    }
  }
  const dto = (row: { id: string; kind: 'EMPLOYEE' | 'BRANCH'; label: string; employeeId: string | null; branchId: string | null; boundAt: Date | null; expiresAt: Date | null; createdAt: Date }) => ({
    id: row.id, kind: row.kind, label: row.label, employeeId: row.employeeId, branchId: row.branchId,
    linked: row.boundAt !== null, linkedAt: row.boundAt?.toISOString() ?? null,
    expiresAt: row.boundAt ? null : row.expiresAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(),
  });

  /** Cierra lo que dependía de una clave: sesión del empleado o tablet de la sucursal. */
  async function closeKey(tx: Pick<PrismaClient, 'user' | 'device'>, key: { employeeId: string | null; deviceRecordId: string | null }) {
    if (key.employeeId) await tx.user.updateMany({ where: { employeeId: key.employeeId, role: 'EMPLOYEE' }, data: { credentialVersion: { increment: 1 } } });
    if (key.deviceRecordId) await tx.device.updateMany({ where: { id: key.deviceRecordId }, data: { active: false } });
  }

  // Con esto RH sabe qué empresa debe escribir el empleado junto con su clave.
  app.get('/access-info', { preHandler: hr, schema: { response: { 200: z.object({ empresa: z.string(), publicUrl: z.string().nullable() }) } } }, async () => ({ empresa: company, publicUrl: publicUrl?.replace(/\/$/, '') ?? null }));

  app.get('/access-keys', { preHandler: hr, schema: { response: { 200: z.array(AccessKeySchema) } } }, async (req, reply) => {
    const rows = await db.accessKey.findMany({ where: { companyId: req.user.companyId, revokedAt: null }, orderBy: { label: 'asc' } });
    return reply.header('Cache-Control', 'no-store').send(rows.map(dto));
  });

  app.post('/access-keys', {
    preHandler: hr,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { body: IssueAccessKeySchema, response: { 201: IssuedAccessKeySchema } },
  }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    const body = req.body;
    const key = generateAccessKey();
    const pin = body.kind === 'EMPLOYEE' && body.withPin ? generatePin() : null;
    const row = await db.$transaction(async (tx) => {
      let label: string; let employeeId: string | null = null; let branchId: string | null = null;
      if (body.kind === 'EMPLOYEE') {
        const employee = await tx.employee.findFirst({ where: { id: body.employeeId, companyId, active: true } });
        if (!employee) throw app.httpErrors.notFound('Empleado activo no encontrado');
        label = employee.name; employeeId = employee.id;
      } else {
        const branch = await tx.branch.findFirst({ where: { id: body.branchId, companyId, active: true } });
        if (!branch) throw app.httpErrors.notFound('Sucursal no disponible');
        label = branch.name; branchId = branch.id;
      }
      const previous = await tx.accessKey.findMany({
        where: { companyId, revokedAt: null, kind: body.kind, ...(employeeId ? { employeeId } : { branchId }) },
      });
      for (const old of previous) {
        await tx.accessKey.update({ where: { id: old.id }, data: { revokedAt: new Date() } });
        await closeKey(tx, old);
      }
      const created = await tx.accessKey.create({ data: { companyId, kind: body.kind, employeeId, branchId, label, keyHash: accessKeyHash(company, key), expiresAt: new Date(Date.now() + LINK_HOURS * 3_600_000), pinHash: pin ? pinHash(company, key, pin) : null } });
      await tx.auditLog.create({ data: { companyId, actorId, action: 'access_key.issued', entity: 'AccessKey', entityId: created.id } });
      return created;
    });
    await publish();
    return reply.code(201).header('Cache-Control', 'no-store').send({ ...dto(row), key, pin });
  });

  app.delete('/access-keys/:id', { preHandler: hr, schema: { params } }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    await db.$transaction(async (tx) => {
      const found = await tx.accessKey.findFirst({ where: { id: req.params.id, companyId, revokedAt: null } });
      if (!found) throw app.httpErrors.notFound('Clave no encontrada');
      await tx.accessKey.update({ where: { id: found.id }, data: { revokedAt: new Date() } });
      await closeKey(tx, found);
      await tx.auditLog.create({ data: { companyId, actorId, action: 'access_key.revoked', entity: 'AccessKey', entityId: found.id } });
    });
    await publish();
    return reply.code(204).send();
  });

  app.post('/access/redeem', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { body: RedeemAccessKeySchema, response: { 200: RedeemedAccessSchema } },
  }, async (req, reply) => {
    // Pone una sesión en el navegador: solo la página del propio servidor puede pedirlo.
    if (!allowedOrigins(req)) throw app.httpErrors.forbidden('Origen de sesión inválido');
    const { key: typed, deviceId, pin } = req.body;
    const key = await db.accessKey.findUnique({ where: { keyHash: accessKeyHash(company, typed) } });
    if (!key || key.revokedAt) throw app.httpErrors.unauthorized('Clave incorrecta, o el enlace ya no sirve. Pide a RH uno nuevo.');
    if (!key.boundDeviceId && key.expiresAt && key.expiresAt.getTime() < Date.now()) {
      throw app.httpErrors.unauthorized('Este enlace venció sin usarse. Pide a RH uno nuevo.');
    }
    if (key.boundDeviceId && key.boundDeviceId !== deviceId) {
      throw app.httpErrors.conflict('Esa clave ya se usó en otro equipo. Pide a RH una clave nueva.');
    }
    if (key.pinHash && !key.boundDeviceId) {
      // El PIN se pide una sola vez, al ligar el teléfono; con 5 fallos el enlace se anula.
      if (!pin) throw app.httpErrors.preconditionRequired('Escribe el PIN de 6 dígitos que te dio RH.');
      const ok = timingSafeEqual(Buffer.from(pinHash(company, typed, pin)), Buffer.from(key.pinHash));
      if (!ok) {
        const failures = key.pinFailures + 1;
        await db.accessKey.update({ where: { id: key.id }, data: failures >= MAX_PIN_FAILURES ? { pinFailures: failures, revokedAt: new Date() } : { pinFailures: failures } });
        throw app.httpErrors.unauthorized(failures >= MAX_PIN_FAILURES
          ? 'Demasiados intentos con PIN equivocado: el enlace se anuló. Pide a RH uno nuevo.'
          : `PIN incorrecto. Te quedan ${MAX_PIN_FAILURES - failures} intentos.`);
      }
    }
    if (!key.boundDeviceId) await db.accessKey.update({ where: { id: key.id }, data: { boundDeviceId: deviceId, boundAt: new Date() } });
    reply.header('Cache-Control', 'no-store');

    if (key.kind === 'BRANCH') {
      const branch = await db.branch.findFirst({ where: { id: key.branchId ?? '', companyId: key.companyId, active: true } });
      if (!branch) throw app.httpErrors.unauthorized('La sucursal ya no está activa');
      const { token, tokenHash } = generateDeviceToken();
      const existing = key.deviceRecordId ? await db.device.findUnique({ where: { id: key.deviceRecordId } }) : null;
      const device = existing
        ? await db.device.update({ where: { id: existing.id }, data: { tokenHash, active: true, name: branch.name } })
        : await db.device.create({ data: { companyId: key.companyId, locationMode: 'FIXED', branchId: branch.id, name: branch.name, tokenHash } });
      if (device.id !== key.deviceRecordId) await db.accessKey.update({ where: { id: key.id }, data: { deviceRecordId: device.id } });
      return { kind: 'BRANCH' as const, deviceToken: token, branch: { id: branch.id, name: branch.name } };
    }

    const employee = await db.employee.findFirst({ where: { id: key.employeeId ?? '', companyId: key.companyId, active: true } });
    if (!employee) throw app.httpErrors.unauthorized('El empleado ya no está activo');
    let user = await db.user.findFirst({ where: { employeeId: employee.id, role: 'EMPLOYEE' } });
    if (!user) {
      user = await db.user.create({ data: {
        companyId: key.companyId, employeeId: employee.id, role: 'EMPLOYEE', name: employee.name,
        email: `${employee.id}@equipo.relo`, passwordHash: await hashPassword(randomBytes(24).toString('base64url')),
      } });
    } else if (user.temporaryPasswordExpiresAt) {
      // Entrar con la clave de RH reemplaza el paso de cambiar la contraseña temporal.
      user = await db.user.update({ where: { id: user.id }, data: { temporaryPasswordExpiresAt: null } });
    }
    const account = await service.account(user.id);
    if (!account) throw app.httpErrors.unauthorized('La cuenta del empleado no está activa');
    const accessToken = await reply.jwtSign(
      { sub: account.id, role: account.role, companyId: account.companyId, cv: account.credentialVersion ?? 0, jti: randomUUID(), mfaVerified: false },
      { expiresIn: `${SESSION_DAYS}d` },
    );
    reply.setCookie(cookieName, accessToken, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400 });
    return { kind: 'EMPLOYEE' as const, user: { id: account.id, name: account.name, email: account.email, role: account.role, companyId: account.companyId } };
  });
};
