import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPrisma, type PrismaClient } from './db.js';
import { ensureCompany } from './first-company.js';
import { migrate } from './sqlite-migrate.js';
import { PrismaUserRepository } from './modules/auth/user.repository.prisma.js';

let dir: string;
let db: PrismaClient;
let alone: Awaited<ReturnType<typeof buildApp>>;
let shared: Awaited<ReturnType<typeof buildApp>>;
let hr: { authorization: string };

const make = (standalone: boolean) => buildApp({
  config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', JWT_SECRET: 'clave-de-prueba-de-al-menos-32-caracteres', STANDALONE: String(standalone) }),
  db, users: new PrismaUserRepository(db),
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'relo-standalone-'));
  const database = join(dir, 'data.sqlite');
  migrate(database, fileURLToPath(new URL('../prisma/migrations', import.meta.url)));
  db = createPrisma(pathToFileURL(database).href);
  await ensureCompany(db, { name: 'Empresa de prueba', email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' });
  alone = await make(true);
  shared = await make(false);
  const login = await alone.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' } });
  hr = { authorization: `Bearer ${login.json().accessToken}` };
});
afterAll(async () => {
  await alone.close();
  await shared.close();
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

describe('modo independiente (solo la tablet)', () => {
  it('atiende a la propia tablet y lo avisa a la web', async () => {
    const response = await alone.inject({ url: '/api/v1/punches/capabilities' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ standalone: true });
    expect((await alone.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' } })).statusCode).toBe(200);
  });

  it('rechaza a cualquier otro equipo, aunque venga por la red o por la VPN', async () => {
    for (const remoteAddress of ['192.168.1.40', '10.77.1.2']) {
      const response = await alone.inject({ url: '/api/v1/punches/capabilities', remoteAddress });
      expect(response.statusCode).toBe(403);
      expect(response.json().message).toContain('propia tablet');
    }
    // Un encabezado falso no hace pasar a otro equipo por la tablet.
    const spoof = await alone.inject({ url: '/api/v1/punches/capabilities', remoteAddress: '192.168.1.40', headers: { 'x-forwarded-for': '127.0.0.1' } });
    expect(spoof.statusCode).toBe(403);
  });

  it('no genera enlaces ni cuentas para otros teléfonos', async () => {
    const key = await alone.inject({ method: 'POST', url: '/api/v1/access-keys', headers: hr, payload: { kind: 'EMPLOYEE' } });
    expect(key.statusCode).toBe(403);
    expect(key.json().message).toContain('no se conecta con otros dispositivos');
    expect((await alone.inject({ method: 'POST', url: '/api/v1/access/redeem', payload: {} })).statusCode).toBe(403);
    expect((await alone.inject({ method: 'POST', url: '/api/v1/employees/abc/mobile-account', headers: hr, payload: {} })).statusCode).toBe(403);
  });

  it('el modo normal sigue hablando con todos', async () => {
    const response = await shared.inject({ url: '/api/v1/punches/capabilities', remoteAddress: '10.77.1.2' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ standalone: false });
    const key = await shared.inject({ method: 'GET', url: '/api/v1/access-keys', headers: hr, remoteAddress: '10.77.1.2' });
    expect(key.statusCode).toBe(200);
  });
});
