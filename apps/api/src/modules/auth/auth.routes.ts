import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ChangePasswordSchema, LoginRequestSchema, LoginResponseSchema, PublicUserSchema } from '@relochecador/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { toPublic, type AuthService } from './auth.service.js';
import type { AuthUser } from './user.repository.js';
import { randomUUID } from 'node:crypto';
import { sessionCookie } from '../../plugins/auth.js';

const ErrorSchema = z.object({ statusCode: z.number(), error: z.string(), message: z.string() });

export interface AuthRoutesOptions {
  service: AuthService;
  production: boolean;
  allowedOrigins: string[];
}

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (app, { service, production, allowedOrigins }) => {
  const { name, options } = sessionCookie(production);

  function isBrowserSession(req: FastifyRequest) {
    const browser = req.headers['x-session-transport'] === 'cookie' ||
      (req.headers.authorization === undefined && Boolean(req.cookies[name]));
    if (browser && !allowedOrigins.includes(req.headers.origin ?? '')) {
      throw app.httpErrors.forbidden('Origen de sesión inválido');
    }
    return browser;
  }

  async function session(reply: FastifyReply, account: AuthUser, browser: boolean) {
    const { id: sub, role, companyId, credentialVersion } = account;
    const accessToken = await reply.jwtSign({ sub, role, companyId, cv: credentialVersion ?? 0, jti: randomUUID() });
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
        response: { 200: LoginResponseSchema, 401: ErrorSchema },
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
      return session(reply, user, browser);
    },
  );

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
    return session(reply, user, browser);
  });

  app.post('/logout', { preHandler: app.authenticateCredential }, async (req, reply) => {
    if (!req.sessionKey) throw app.httpErrors.unauthorized('No autenticado');
    await app.revokeSession(req.sessionKey);
    if (req.headers.authorization === undefined) reply.clearCookie(name, options);
    return reply.header('Cache-Control', 'no-store').code(204).send();
  });
};
