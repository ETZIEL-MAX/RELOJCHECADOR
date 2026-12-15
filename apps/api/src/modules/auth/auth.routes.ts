import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ChangePasswordSchema, LoginOutcomeSchema, LoginRequestSchema, LoginResponseSchema, PublicUserSchema, VerifyMfaSchema } from '@relochecador/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { toPublic, type AuthService } from './auth.service.js';
import type { AuthUser } from './user.repository.js';
import { randomUUID } from 'node:crypto';
import type { OriginPolicy } from '../../origin-policy.js';
import { sessionCookie, type JwtUser } from '../../plugins/auth.js';
import { privilegedRole, type MfaService } from './mfa.js';

const ErrorSchema = z.object({ statusCode: z.number(), error: z.string(), message: z.string() });

export interface AuthRoutesOptions {
  service: AuthService;
  production: boolean;
  allowedOrigins: OriginPolicy;
  mfa?: MfaService | undefined;
}

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (app, { service, production, allowedOrigins, mfa }) => {
  const { name, options } = sessionCookie(production);

  function isBrowserSession(req: FastifyRequest) {
    const browser = req.headers['x-session-transport'] === 'cookie' ||
      (req.headers.authorization === undefined && Boolean(req.cookies[name]));
    if (browser && !allowedOrigins(req)) {
      throw app.httpErrors.forbidden('Origen de sesión inválido');
    }
    return browser;
  }

  async function session(reply: FastifyReply, account: AuthUser, browser: boolean, mfaVerified = false) {
    const { id: sub, role, companyId, credentialVersion } = account;
    const accessToken = await reply.jwtSign({ sub, role, companyId, cv: credentialVersion ?? 0, jti: randomUUID(), mfaVerified });
    reply.header('Cache-Control', 'no-store');
    if (browser) {
      reply.setCookie(name, accessToken, options);
      return { user: toPublic(account) };
    }
    return { accessToken, user: toPublic(account) };
  }
  app.post(
    '/login',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        body: LoginRequestSchema,
        response: { 200: LoginOutcomeSchema, 401: ErrorSchema },
      },
    },
    async (req, reply) => {
      const browser = isBrowserSession(req);
      const user = await service.login(req.body.email, req.body.password);
      if (!user) {
        return reply
          .code(401)
          .send({ statusCode: 401, error: 'Unauthorized', message: 'Correo o contraseña incorrectos' });
      }
      if (mfa && privilegedRole(user.role)) {
        const setup = await mfa.setup(user);
        const ticket = app.jwt.sign({
          sub: user.id, companyId: user.companyId, role: user.role, cv: user.credentialVersion ?? 0,
          stage: 'mfa', browser, jti: randomUUID(), ...(setup && { setup: setup.sealed }),
        }, { expiresIn: '5m' });
        return reply.header('Cache-Control', 'no-store').send({
          ticket, ...(setup && { setup: { qr: setup.qr, secret: setup.secret } }),
        });
      }
      return session(reply, user, browser);
    },
  );

  app.post('/mfa', {
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
    schema: { body: VerifyMfaSchema, response: { 200: LoginResponseSchema } },
  }, async (req, reply) => {
    if (!mfa) throw app.httpErrors.notFound('Verificación en dos pasos no disponible');
    const browser = isBrowserSession(req);
    const { ticket, code } = req.body;
    let pending: JwtUser;
    try { pending = app.jwt.verify<JwtUser>(ticket); } catch {
      throw app.httpErrors.unauthorized('El paso de verificación caducó. Inicia sesión de nuevo.');
    }
    if (pending.stage !== 'mfa' || pending.browser !== browser || !pending.exp) {
      throw app.httpErrors.unauthorized('El paso de verificación no es válido.');
    }
    const user = await service.account(pending.sub);
    if (!user || user.companyId !== pending.companyId || user.role !== pending.role || !privilegedRole(user.role) ||
        (user.credentialVersion ?? 0) !== pending.cv) throw app.httpErrors.unauthorized('Inicia sesión de nuevo.');
    if (!await mfa.allowAttempt(user.id)) throw app.httpErrors.tooManyRequests('Demasiados intentos. Espera cinco minutos.');
    const verified = await mfa.verify(user, ticket, new Date(pending.exp * 1000), code, pending.setup);
    if (!verified) throw app.httpErrors.unauthorized('Código incorrecto, vencido o ya utilizado.');
    return { ...await session(reply, user, browser, true), ...verified };
  });

  app.get(
    '/me',
    {
      preHandler: [app.authenticateCredential],
      schema: { response: { 200: PublicUserSchema, 401: ErrorSchema } },
    },
    async (req, reply) => {
      const user = await service.me(req.user.sub);
      if (!user) {
        return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'No autenticado' });
      }
      reply.header('Cache-Control', 'no-store');
      return user;
    },
  );

  app.post('/password', {
    preHandler: app.authenticateCredential,
    config: { rateLimit: { max: 6, timeWindow: '1 minute' } },
    schema: { body: ChangePasswordSchema, response: { 200: LoginResponseSchema, 403: ErrorSchema } },
  }, async (req, reply) => {
    const browser = isBrowserSession(req);
    const user = await service.changePassword(req.user.sub, req.user.cv ?? 0, req.body.currentPassword, req.body.newPassword);
    if (!user) return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'No se pudo cambiar la contraseña. Verifica la contraseña actual.' });
    return session(reply, user, browser, req.user.mfaVerified);
  });

  app.post('/logout', { preHandler: app.authenticateCredential }, async (req, reply) => {
    if (!req.sessionKey) throw app.httpErrors.unauthorized('No autenticado');
    await app.revokeSession(req.sessionKey);
    if (req.headers.authorization === undefined) reply.clearCookie(name, options);
    return reply.header('Cache-Control', 'no-store').code(204).send();
  });
};
