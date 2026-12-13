import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { loadConfig } from '../../config.js';
import { hashPassword } from './password.js';
import type { AuthUser, UserRepository } from './user.repository.js';

const config = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 's'.repeat(40),
  LOG_LEVEL: 'silent',
});

class InMemoryUsers implements UserRepository {
  constructor(private readonly users: AuthUser[]) {}
  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }
  async findById(id: string) {
    return this.users.find((u) => u.id === id) ?? null;
  }
}

let app: FastifyInstance;

beforeEach(async () => {
  const passwordHash = await hashPassword('Secreto#2026');
  const users = new InMemoryUsers([
    { id: 'u-admin', email: 'admin@demo.mx', name: 'Admin', role: 'ADMIN', companyId: 'c1', active: true, passwordHash },
    { id: 'u-rh', email: 'rh@demo.mx', name: 'RH', role: 'HR', companyId: 'c1', active: true, passwordHash },
    { id: 'u-emp', email: 'emp@demo.mx', name: 'Emp', role: 'EMPLOYEE', companyId: 'c1', active: true, passwordHash },
    { id: 'u-off', email: 'baja@demo.mx', name: 'Baja', role: 'HR', companyId: 'c1', active: false, passwordHash },
  ]);
  app = await buildApp({ config, users });
  // Ruta de prueba para el guardia de roles
  app.get('/test/solo-rh', { preHandler: [app.authenticate, app.requireRole('HR')] }, async () => ({ ok: true }));
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

async function login(email: string, password = 'Secreto#2026') {
  return app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
}

describe('GET /health', () => {
  it('responde ok sin autenticación', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });
});

describe('POST /api/v1/auth/login', () => {
  it('devuelve un token y el usuario sin el hash', async () => {
    const res = await login('RH@demo.mx');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.accessToken).toBe('string');
    expect(body.user).toEqual({ id: 'u-rh', email: 'rh@demo.mx', name: 'RH', role: 'HR', companyId: 'c1' });
    expect(JSON.stringify(body)).not.toContain('argon2');
  });

  it('401 con contraseña incorrecta', async () => {
    const res = await login('rh@demo.mx', 'mala');
    expect(res.statusCode).toBe(401);
  });

  it('401 con el mismo mensaje si el usuario no existe', async () => {
    const wrong = await login('rh@demo.mx', 'mala');
    const missing = await login('nadie@demo.mx');
    expect(missing.statusCode).toBe(401);
    expect(missing.json().message).toBe(wrong.json().message);
  });

  it('401 si el usuario está dado de baja', async () => {
    const res = await login('baja@demo.mx');
    expect(res.statusCode).toBe(401);
  });

  it('400 si el cuerpo no es válido', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'x' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('GET /api/v1/auth/me', () => {
  it('401 sin token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(res.statusCode).toBe(401);
  });

  it('401 con token inválido', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: 'Bearer basura' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('devuelve el usuario del token', async () => {
    const { accessToken } = (await login('emp@demo.mx')).json();
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: 'u-emp', role: 'EMPLOYEE', companyId: 'c1' });
  });
});

describe('requireRole', () => {
  async function get(email: string) {
    const { accessToken } = (await login(email)).json();
    return app.inject({ method: 'GET', url: '/test/solo-rh', headers: { authorization: `Bearer ${accessToken}` } });
  }

  it('permite el rol requerido', async () => {
    expect((await get('rh@demo.mx')).statusCode).toBe(200);
  });

  it('ADMIN pasa cualquier guardia', async () => {
    expect((await get('admin@demo.mx')).statusCode).toBe(200);
  });

  it('403 para un rol sin permiso', async () => {
    expect((await get('emp@demo.mx')).statusCode).toBe(403);
  });
});

it('revoca el token de la sesión que sale y conserva otra sesión de la misma cuenta', async () => {
  const first = (await login('rh@demo.mx')).json().accessToken;
  const second = (await login('rh@demo.mx')).json().accessToken;
  expect(first).not.toEqual(second);
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const logout = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: bearer(first) });
  expect(logout.statusCode).toBe(204);
  expect((await app.inject({ url: '/api/v1/auth/me', headers: bearer(first) })).statusCode).toBe(401);
  expect((await app.inject({ url: '/api/v1/auth/me', headers: bearer(second) })).statusCode).toBe(200);
});

it('inicia sesión web con una cookie HttpOnly, exige el origen en escrituras y revoca la cookie al salir', async () => {
  const origin = 'http://localhost:5173';
  const webLogin = (requestOrigin: string) => app.inject({
    method: 'POST', url: '/api/v1/auth/login',
    headers: { origin: requestOrigin, 'x-session-transport': 'cookie' },
    payload: { email: 'rh@demo.mx', password: 'Secreto#2026' },
  });
  expect((await webLogin('https://otro.test')).statusCode).toBe(403);
  const session = await webLogin(origin);
  expect(session.statusCode).toBe(200);
  expect(session.json()).toEqual({ user: expect.objectContaining({ email: 'rh@demo.mx' }) });
  const sessionCookie = String(session.headers['set-cookie']);
  expect(sessionCookie).toContain('HttpOnly');
  expect(sessionCookie).toContain('SameSite=Strict');
  const cookie = sessionCookie.split(';')[0]!;
  expect((await app.inject({ url: '/api/v1/auth/me', headers: { cookie } })).statusCode).toBe(200);
  const logout = (requestOrigin: string) => app.inject({
    method: 'POST', url: '/api/v1/auth/logout', headers: { origin: requestOrigin, cookie },
  });
  expect((await logout('https://otro.test')).statusCode).toBe(403);
  expect((await logout(origin)).statusCode).toBe(204);
  expect((await app.inject({ url: '/api/v1/auth/me', headers: { cookie } })).statusCode).toBe(401);
});
