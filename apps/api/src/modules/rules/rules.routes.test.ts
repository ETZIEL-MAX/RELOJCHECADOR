import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadConfig } from '../../config.js';
import { configureSqlite, createPrisma } from '../../db.js';
import { hashPassword } from '../auth/password.js';
import { PrismaUserRepository } from '../auth/user.repository.prisma.js';
import { FaceVault } from '../biometrics/face-vault.js';

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'relo-rules-'));
  const url = pathToFileURL(join(directory, 'test.sqlite')).href;
  const migrationsDir = new URL('../../../prisma/migrations/', import.meta.url);
  const folders = (await readdir(migrationsDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const initial = new DatabaseSync(join(directory, 'test.sqlite'));
  for (const folder of folders) initial.exec(await readFile(new URL(`${folder}/migration.sql`, migrationsDir), 'utf8'));
  initial.close();
  const db = createPrisma(url);
  await configureSqlite(db);
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: randomUUID() + randomUUID(), LOG_LEVEL: 'error' });
  const app = await buildApp({
    config, db, users: new PrismaUserRepository(db),
    biometrics: { analyzer: { analyze: async () => [] }, vault: new FaceVault(Buffer.alloc(32, 7)) },
  });
  const company = await db.company.create({ data: { name: 'Empresa' } });
  const branch = await db.branch.create({ data: { companyId: company.id, name: 'Matriz', lat: 19.4, lng: -99.1, radiusMeters: 100, maxAccuracyMeters: 80 } });
  const employee = await db.employee.create({ data: { companyId: company.id, branchId: branch.id, number: '1', name: 'Ana', dailySalary: 300 } });
  const other = await db.employee.create({ data: { companyId: company.id, branchId: branch.id, number: '2', name: 'Beto', dailySalary: 300 } });
  const password = 'Prueba#Reglas2026';
  const passwordHash = await hashPassword(password);
  await db.user.createMany({ data: [
    { companyId: company.id, email: 'rh@demo.test', name: 'RH', role: 'HR', passwordHash },
    { companyId: company.id, email: 'ana@demo.test', name: 'Ana', role: 'EMPLOYEE', employeeId: employee.id, passwordHash },
  ] });
  const token = async (email: string) =>
    (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } })).json<{ accessToken: string }>().accessToken;
  const as = async (email: string) => ({ authorization: `Bearer ${await token(email)}` });
  return { app, db, employee, other, as };
}

it('sin reglamento no hay nada que aceptar', async () => {
  const { app, as } = await setup();
  const res = await app.inject({ url: '/api/v1/rules', headers: await as('ana@demo.test') });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toBeNull();
});

it('RH publica el reglamento y el empleado debe aceptarlo; al cambiarlo, vuelve a pendiente', async () => {
  const { app, as, other } = await setup();
  const hr = await as('rh@demo.test');
  const ana = await as('ana@demo.test');

  const forbidden = await app.inject({ method: 'PUT', url: '/api/v1/rules', headers: ana, payload: { text: 'x' } });
  expect(forbidden.statusCode).toBe(403);
  const empty = await app.inject({ method: 'PUT', url: '/api/v1/rules', headers: hr, payload: { text: '   ' } });
  expect(empty.statusCode).toBe(400);

  const put = await app.inject({ method: 'PUT', url: '/api/v1/rules', headers: hr, payload: { text: 'Tolerancia de 10 minutos; 3 retardos = 1 falta.' } });
  expect(put.statusCode, put.body).toBe(200);
  expect(put.json()).toMatchObject({ version: 1, hasPdf: false, accepted: null });

  const before = await app.inject({ url: '/api/v1/rules', headers: ana });
  expect(before.json()).toMatchObject({ version: 1, text: expect.stringContaining('3 retardos'), accepted: false });

  const accept = await app.inject({ method: 'POST', url: '/api/v1/rules/accept', headers: ana });
  expect(accept.statusCode, accept.body).toBe(200);
  expect((await app.inject({ url: '/api/v1/rules', headers: ana })).json()).toMatchObject({ accepted: true });

  const list = await app.inject({ url: '/api/v1/rules/acceptances', headers: hr });
  expect(list.json()).toMatchObject({ version: 1, employees: [
    { name: 'Ana', accepted: true }, { employeeId: other.id, name: 'Beto', accepted: false },
  ] });

  await app.inject({ method: 'PUT', url: '/api/v1/rules', headers: hr, payload: { text: 'Versión nueva del reglamento.' } });
  expect((await app.inject({ url: '/api/v1/rules', headers: ana })).json()).toMatchObject({ version: 2, accepted: false });
});

it('el PDF se guarda y se descarga solo con sesión de la empresa', async () => {
  const { app, as } = await setup();
  const hr = await as('rh@demo.test');
  const pdf = Buffer.from('%PDF-1.4 reglamento').toString('base64');
  const put = await app.inject({ method: 'PUT', url: '/api/v1/rules', headers: hr, payload: { text: '', pdf } });
  expect(put.statusCode, put.body).toBe(200);
  expect(put.json()).toMatchObject({ hasPdf: true });
  const file = await app.inject({ url: '/api/v1/rules/pdf', headers: await as('ana@demo.test') });
  expect(file.statusCode).toBe(200);
  expect(file.headers['content-type']).toContain('application/pdf');
  expect(file.body).toContain('%PDF-1.4');
  expect((await app.inject({ url: '/api/v1/rules/pdf' })).statusCode).toBe(401);
  const notPdf = await app.inject({ method: 'PUT', url: '/api/v1/rules', headers: hr, payload: { text: '', pdf: Buffer.from('no soy pdf').toString('base64') } });
  expect(notPdf.statusCode).toBe(400);
});

it('con reglamento publicado, el empleado no puede iniciar una checada hasta aceptarlo', async () => {
  const { app, as } = await setup();
  const hr = await as('rh@demo.test');
  const ana = await as('ana@demo.test');
  await app.inject({ method: 'PUT', url: '/api/v1/rules', headers: hr, payload: { text: 'Reglamento.' } });
  const blocked = await app.inject({ method: 'POST', url: '/api/v1/punches/challenge', headers: ana, payload: {} });
  expect(blocked.statusCode).toBe(409);
  expect(blocked.json()).toMatchObject({ message: expect.stringContaining('reglamento') });
  await app.inject({ method: 'POST', url: '/api/v1/rules/accept', headers: ana });
  const next = await app.inject({ method: 'POST', url: '/api/v1/punches/challenge', headers: ana, payload: {} });
  expect(next.json()).not.toMatchObject({ message: expect.stringContaining('reglamento') });
});
