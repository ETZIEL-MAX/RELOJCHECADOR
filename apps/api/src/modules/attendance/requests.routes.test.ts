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
import { verifyChain } from './seal.js';

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'relo-requests-'));
  const path = join(directory, 'test.sqlite');
  const migrations = new URL('../../../prisma/migrations/', import.meta.url);
  const folders = (await readdir(migrations, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const initial = new DatabaseSync(path);
  for (const folder of folders) initial.exec(await readFile(new URL(`${folder}/migration.sql`, migrations), 'utf8'));
  initial.close();
  const url = pathToFileURL(path).href;
  const db = createPrisma(url);
  await configureSqlite(db);
  const app = await buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: randomUUID() + randomUUID(), LOG_LEVEL: 'error' }), db, users: new PrismaUserRepository(db) });
  const company = await db.company.create({ data: { name: 'Empresa', timezone: 'UTC' } });
  const branch = await db.branch.create({ data: { companyId: company.id, name: 'Matriz', lat: 19.4, lng: -99.1 } });
  const schedule = await db.schedule.create({ data: { companyId: company.id, name: 'Oficina', days: { create: [0, 1, 2, 3, 4, 5, 6].map((weekday) => (
    weekday === 0 || weekday === 6 ? { weekday, isRestDay: true } : { weekday, inTime: '09:00', outTime: '18:00', breakMin: 60 })) } } });
  const ana = await db.employee.create({ data: { companyId: company.id, branchId: branch.id, number: '1', name: 'Ana', dailySalary: 300, scheduleId: schedule.id } });
  const passwordHash = await hashPassword('Prueba#Solicitudes2026');
  await db.user.create({ data: { companyId: company.id, email: 'rh@demo.test', name: 'RH', role: 'HR', passwordHash } });
  await db.user.create({ data: { companyId: company.id, email: 'ana@demo.test', name: 'Ana', role: 'EMPLOYEE', employeeId: ana.id, passwordHash } });
  const as = async (email: string) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: 'Prueba#Solicitudes2026' } })).json<{ accessToken: string }>().accessToken}` });
  return { app, db, ana, as };
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

it('el trabajador pide corregir una checada dentro de 15 días y RH la aprueba sin tocar la original', async () => {
  const { app, db, ana, as } = await setup();
  const worker = await as('ana@demo.test');
  const rh = await as('rh@demo.test');
  const body = { at: daysAgo(3), type: 'OUT', kind: 'FORGOT_PUNCH', note: 'Se me olvidó checar la salida' };
  const old = await app.inject({ method: 'POST', url: '/api/v1/corrections', headers: worker, payload: { ...body, at: daysAgo(16) } });
  expect(old.statusCode).toBe(400);
  const future = await app.inject({ method: 'POST', url: '/api/v1/corrections', headers: worker, payload: { ...body, at: new Date(Date.now() + 3_600_000).toISOString() } });
  expect(future.statusCode).toBe(400);
  const created = await app.inject({ method: 'POST', url: '/api/v1/corrections', headers: worker, payload: body });
  expect(created.statusCode, created.body).toBe(201);
  const id = created.json<{ id: string }>().id;
  // El trabajador no puede decidir; RH sí.
  expect((await app.inject({ method: 'PATCH', url: `/api/v1/corrections/${id}/decision`, headers: worker, payload: { status: 'APPROVED', note: 'yo' } })).statusCode).toBe(403);
  expect((await app.inject({ url: '/api/v1/corrections?status=PENDING', headers: rh })).json()).toHaveLength(1);
  const approved = await app.inject({ method: 'PATCH', url: `/api/v1/corrections/${id}/decision`, headers: rh, payload: { status: 'APPROVED', note: 'Confirmado con su jefe' } });
  expect(approved.statusCode, approved.body).toBe(200);
  expect(approved.json()).toMatchObject({ status: 'APPROVED', employeeName: 'Ana' });
  const punch = await db.punch.findFirstOrThrow({ where: { employeeId: ana.id } });
  expect(punch).toMatchObject({ type: 'OUT', method: 'CORRECTION', status: 'OK' });
  expect((await app.inject({ method: 'PATCH', url: `/api/v1/corrections/${id}/decision`, headers: rh, payload: { status: 'REJECTED', note: 'otra vez' } })).statusCode).toBe(404);
  expect(await db.auditLog.count({ where: { action: { in: ['correction.requested', 'correction.approved'] } } })).toBe(2);
  expect((await app.inject({ url: '/api/v1/corrections/mine', headers: worker })).json()).toHaveLength(1);
  expect(await verifyChain(db)).toMatchObject({ ok: true, total: 1 });
});

it('las incidencias de varios días justifican las faltas del periodo en la asistencia', async () => {
  const { app, ana, as, db } = await setup();
  const worker = await as('ana@demo.test');
  const rh = await as('rh@demo.test');
  const pending = await app.inject({ method: 'POST', url: '/api/v1/leaves', headers: worker, payload: { kind: 'VACATION', start: '2026-12-14', end: '2026-12-15', note: 'Viaje' } });
  expect(pending.statusCode, pending.body).toBe(201);
  expect(pending.json()).toMatchObject({ status: 'PENDING', kind: 'VACATION' });
  expect((await app.inject({ method: 'POST', url: '/api/v1/leaves', headers: worker, payload: { kind: 'VACATION', start: '2026-12-15', end: '2026-12-14' } })).statusCode).toBe(400);
  const range = '?start=2026-12-14&end=2026-12-15';
  const before = (await app.inject({ url: `/api/v1/reports/attendance${range}`, headers: rh })).json<{ employees: Array<{ days: Array<{ status: string }> }> }>();
  expect(before.employees[0]?.days.map((d) => d.status)).not.toContain('JUSTIFIED');
  await app.inject({ method: 'PATCH', url: `/api/v1/leaves/${pending.json<{ id: string }>().id}/decision`, headers: rh, payload: { status: 'APPROVED', note: 'Autorizadas' } });
  const hrLeave = await app.inject({ method: 'POST', url: '/api/v1/leaves', headers: rh, payload: { employeeId: ana.id, kind: 'SICK_LEAVE', start: '2026-12-10', end: '2026-12-11' } });
  expect(hrLeave.json()).toMatchObject({ status: 'APPROVED' });
  const after = (await app.inject({ url: `/api/v1/reports/attendance${range}`, headers: rh })).json<{ employees: Array<{ days: Array<{ status: string }> }> }>();
  expect(after.employees[0]?.days.map((d) => d.status)).toEqual(['JUSTIFIED', 'JUSTIFIED']);
  expect(await db.auditLog.count({ where: { entity: 'LeaveRecord' } })).toBe(3);
});
