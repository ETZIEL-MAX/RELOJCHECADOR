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
import { faceModel, type FaceSample } from '../biometrics/face-policy.js';
import { FaceVault } from '../biometrics/face-vault.js';

const descriptor = (match = 1) => [match, Math.sqrt(1 - match ** 2), ...Array<number>(1022).fill(0)];
const sample = (match = 1): FaceSample => ({ embedding: descriptor(match), yaw: 0, live: .9, real: .92 });
const frames = ['AAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAAAB', 'AAAAAAAAAAAAAAAAAAAAAAAC'];

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'relo-hours-'));
  const url = pathToFileURL(join(directory, 'test.sqlite')).href;
  const migrationsDir = new URL('../../../prisma/migrations/', import.meta.url);
  const folders = (await readdir(migrationsDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const initial = new DatabaseSync(join(directory, 'test.sqlite'));
  for (const folder of folders) initial.exec(await readFile(new URL(`${folder}/migration.sql`, migrationsDir), 'utf8'));
  initial.close();
  const db = createPrisma(url);
  await configureSqlite(db);
  // Estas pruebas envejecen o borran checadas a propósito; en operación esta tabla está siempre vacía.
  await db.$executeRawUnsafe('INSERT INTO integrity_override (id) VALUES (1)');
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: randomUUID() + randomUUID(), LOG_LEVEL: 'error' });
  const vault = new FaceVault(Buffer.alloc(32, 7));
  let reading = [sample(), sample(), sample()];
  const app = await buildApp({
    config, db, users: new PrismaUserRepository(db),
    biometrics: { analyzer: { analyze: async () => reading }, vault },
  });
  const company = await db.company.create({ data: { name: 'Empresa', timezone: 'UTC' } });
  const branch = await db.branch.create({ data: { companyId: company.id, name: 'Matriz', lat: 19.4, lng: -99.1, radiusMeters: 100, maxAccuracyMeters: 80 } });
  const schedule = await db.schedule.create({ data: { companyId: company.id, name: 'Oficina', days: { create: [0, 1, 2, 3, 4, 5, 6].map((weekday) => (
    weekday === 0 || weekday === 6 ? { weekday, isRestDay: true } : { weekday, inTime: '09:00', outTime: '18:00', breakMin: 60 })) } } });
  const ana = await db.employee.create({ data: { companyId: company.id, branchId: branch.id, number: '1', name: 'Ana', dailySalary: 300, scheduleId: schedule.id } });
  const beto = await db.employee.create({ data: { companyId: company.id, branchId: branch.id, number: '2', name: 'Beto', dailySalary: 300, scheduleId: schedule.id } });
  await db.payrollRuleSet.create({ data: { companyId: company.id, version: 1 } });
  const password = 'Prueba#Horas2026';
  const passwordHash = await hashPassword(password);
  const [rh] = await Promise.all([
    db.user.create({ data: { companyId: company.id, email: 'rh@demo.test', name: 'RH', role: 'HR', passwordHash } }),
    db.user.create({ data: { companyId: company.id, email: 'ana@demo.test', name: 'Ana', role: 'EMPLOYEE', employeeId: ana.id, passwordHash } }),
    db.user.create({ data: { companyId: company.id, email: 'beto@demo.test', name: 'Beto', role: 'EMPLOYEE', employeeId: beto.id, passwordHash } }),
  ]);
  for (const employee of [ana, beto]) {
    const identity = { companyId: company.id, employeeId: employee.id, model: faceModel };
    await db.faceProfile.create({ data: { ...identity, sealed: vault.seal(identity, [descriptor()]), referencePhoto: new Uint8Array([1]), noticeVersion: 'confirmado', enrolledBy: rh.id } });
  }
  // Lunes 14 y martes 15 de diciembre de 2026: Ana trabaja los dos días completos.
  const at = (date: string, time: string) => new Date(`${date}T${time}:00.000Z`);
  const punch = (employeeId: string, type: 'IN' | 'OUT' | 'BREAK_OUT' | 'BREAK_IN', date: string, time: string) =>
    db.punch.create({ data: { companyId: company.id, employeeId, branchId: branch.id, type, status: 'OK', at: at(date, time) } });
  for (const date of ['2026-12-14', '2026-12-15']) {
    await punch(ana.id, 'IN', date, '09:00'); await punch(ana.id, 'BREAK_OUT', date, '14:00');
    await punch(ana.id, 'BREAK_IN', date, '15:00'); await punch(ana.id, 'OUT', date, '18:00');
  }
  const token = async (email: string) =>
    (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } })).json<{ accessToken: string }>().accessToken;
  const as = async (email: string) => ({ authorization: `Bearer ${await token(email)}` });
  return { app, db, ana, beto, as, setReading: (next: FaceSample[]) => { reading = next; } };
}

async function enter(ctx: Awaited<ReturnType<typeof setup>>, email = 'ana@demo.test') {
  const headers = await ctx.as(email);
  const challenge = (await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/challenge', headers })).json<{ id: string }>();
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/enter', headers, payload: { faceProof: { challengeId: challenge.id, frames } } });
  return { headers, res };
}

const range = { start: '2026-12-14', end: '2026-12-15' };

it('RH publica las horas del periodo y cada empleado queda pendiente de confirmar', async () => {
  const ctx = await setup();
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: await ctx.as('rh@demo.test'), payload: range });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ published: 2 });
  const list = await ctx.app.inject({ url: '/api/v1/hours/statements?start=2026-12-14&end=2026-12-15', headers: await ctx.as('rh@demo.test') });
  expect(list.json().map((r: { employeeName: string; status: string }) => [r.employeeName, r.status])).toEqual([['Ana', 'PENDING'], ['Beto', 'PENDING']]);
});

it('un empleado no puede publicar horas ni ver las de RH', async () => {
  const ctx = await setup();
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: await ctx.as('ana@demo.test'), payload: range });
  expect(res.statusCode).toBe(403);
});

it('sin escanear el rostro no se ven las horas; con el rostro correcto sí, con su desglose', async () => {
  const ctx = await setup();
  await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: await ctx.as('rh@demo.test'), payload: range });
  const headers = await ctx.as('ana@demo.test');
  expect((await ctx.app.inject({ url: '/api/v1/hours/mine', headers })).statusCode).toBe(401);
  const { res } = await enter(ctx);
  expect(res.statusCode).toBe(200);
  const { token } = res.json<{ token: string }>();
  const mine = await ctx.app.inject({ url: '/api/v1/hours/mine', headers: { ...headers, 'x-hours-token': token } });
  expect(mine.statusCode).toBe(200);
  const [statement] = mine.json();
  expect(statement).toMatchObject({ start: '2026-12-14', end: '2026-12-15', status: 'PENDING' });
  expect(statement.snapshot.workedMinutes).toBe(2 * 480);
  expect(statement.snapshot.days).toEqual([
    expect.objectContaining({ date: '2026-12-14', in: '09:00', out: '18:00', breakMinutes: 60, workedMinutes: 480 }),
    expect.objectContaining({ date: '2026-12-15', workedMinutes: 480 }),
  ]);
});

it('un rostro distinto no entra', async () => {
  const ctx = await setup();
  ctx.setReading([sample(.1), sample(.1), sample(.1)]);
  const { res } = await enter(ctx);
  expect(res.statusCode).toBe(409);
});

it('el reto facial se usa una sola vez', async () => {
  const ctx = await setup();
  const headers = await ctx.as('ana@demo.test');
  const challenge = (await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/challenge', headers })).json<{ id: string }>();
  const payload = { faceProof: { challengeId: challenge.id, frames } };
  expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/enter', headers, payload })).statusCode).toBe(200);
  expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/enter', headers, payload })).statusCode).toBe(409);
});

it('estoy de acuerdo exige otro escaneo del rostro y deja constancia', async () => {
  const ctx = await setup();
  await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: await ctx.as('rh@demo.test'), payload: range });
  const { headers, res } = await enter(ctx);
  const session = { ...headers, 'x-hours-token': res.json<{ token: string }>().token };
  const [statement] = (await ctx.app.inject({ url: '/api/v1/hours/mine', headers: session })).json();
  // Sin reto nuevo no hay confirmación.
  expect((await ctx.app.inject({ method: 'POST', url: `/api/v1/hours/${statement.id}/agree`, headers: session,
    payload: { faceProof: { challengeId: randomUUID(), frames } } })).statusCode).toBe(409);
  const challenge = (await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/challenge', headers })).json<{ id: string }>();
  const agree = await ctx.app.inject({ method: 'POST', url: `/api/v1/hours/${statement.id}/agree`, headers: session,
    payload: { faceProof: { challengeId: challenge.id, frames } } });
  expect(agree.statusCode).toBe(200);
  expect(agree.json()).toMatchObject({ status: 'AGREED' });
  const row = await ctx.db.hoursStatement.findUniqueOrThrow({ where: { id: statement.id } });
  expect(row.agreedAt).toBeTruthy();
  expect(row.agreedFaceScore).toBeGreaterThan(.9);
  expect(await ctx.db.auditLog.count({ where: { action: 'hours.agreed' } })).toBe(1);
  // Ya confirmado: no se puede confirmar otra vez.
  const again = (await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/challenge', headers })).json<{ id: string }>();
  expect((await ctx.app.inject({ method: 'POST', url: `/api/v1/hours/${statement.id}/agree`, headers: session,
    payload: { faceProof: { challengeId: again.id, frames } } })).statusCode).toBe(409);
});

it('nadie confirma las horas de otra persona', async () => {
  const ctx = await setup();
  await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: await ctx.as('rh@demo.test'), payload: range });
  const anaStatement = await ctx.db.hoursStatement.findFirstOrThrow({ where: { employeeId: ctx.ana.id } });
  const { headers, res } = await enter(ctx, 'beto@demo.test');
  const session = { ...headers, 'x-hours-token': res.json<{ token: string }>().token };
  const challenge = (await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/challenge', headers })).json<{ id: string }>();
  const attempt = await ctx.app.inject({ method: 'POST', url: `/api/v1/hours/${anaStatement.id}/agree`, headers: session,
    payload: { faceProof: { challengeId: challenge.id, frames } } });
  expect(attempt.statusCode).toBe(404);
});

it('si RH vuelve a publicar con cifras distintas, la confirmación anterior se reinicia y queda en bitácora', async () => {
  const ctx = await setup();
  const rh = await ctx.as('rh@demo.test');
  await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: rh, payload: range });
  const { headers, res } = await enter(ctx);
  const session = { ...headers, 'x-hours-token': res.json<{ token: string }>().token };
  const [statement] = (await ctx.app.inject({ url: '/api/v1/hours/mine', headers: session })).json();
  const challenge = (await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/challenge', headers })).json<{ id: string }>();
  await ctx.app.inject({ method: 'POST', url: `/api/v1/hours/${statement.id}/agree`, headers: session, payload: { faceProof: { challengeId: challenge.id, frames } } });
  // Sin cambios: no se toca la confirmación.
  expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: rh, payload: range })).json()).toMatchObject({ unchanged: 2 });
  expect((await ctx.db.hoursStatement.findUniqueOrThrow({ where: { id: statement.id } })).agreedAt).toBeTruthy();
  // RH corrige una salida: cambian las cifras y hay que confirmar de nuevo.
  await ctx.db.punch.updateMany({ where: { employeeId: ctx.ana.id, type: 'OUT', at: new Date('2026-12-15T18:00:00.000Z') }, data: { at: new Date('2026-12-15T17:00:00.000Z') } });
  expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/hours/publish', headers: rh, payload: range })).json()).toMatchObject({ published: 1, unchanged: 1 });
  const row = await ctx.db.hoursStatement.findUniqueOrThrow({ where: { id: statement.id } });
  expect(row.agreedAt).toBeNull();
  expect(await ctx.db.auditLog.count({ where: { action: 'hours.republished' } })).toBe(1);
});

it('el reporte de horas dice cuánto debía, cuánto trabajó y cuánto le falta a cada empleado, y solo lo ve RH', async () => {
  const ctx = await setup();
  const query = `start=${range.start}&end=${range.end}`;
  const rh = await ctx.app.inject({ method: 'GET', url: `/api/v1/hours/report?${query}`, headers: await ctx.as('rh@demo.test') });
  expect(rh.statusCode, rh.body).toBe(200);
  const report = rh.json<{ company: string; rows: { name: string; expectedMinutes: number; workedMinutes: number; missingMinutes: number; days: { date: string; in: string | null }[] }[] }>();
  expect(report.company).toBe('Empresa');
  // Quien más horas debe va primero: Beto no checó nada (2 días de 8 h) y Ana cumplió.
  expect(report.rows.map((row) => [row.name, row.expectedMinutes, row.workedMinutes, row.missingMinutes])).toEqual([
    ['Beto', 960, 0, 960], ['Ana', 960, 960, 0],
  ]);
  expect(report.rows[1]?.days.map((day) => day.in)).toEqual(['09:00', '09:00']);
  expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/hours/report?${query}`, headers: await ctx.as('ana@demo.test') })).statusCode).toBe(403);
  expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/hours/report?${query}` })).statusCode).toBe(401);
});

it('el reporte de horas se descarga en Excel con resumen y detalle por día', async () => {
  const ctx = await setup();
  const query = `start=${range.start}&end=${range.end}`;
  const res = await ctx.app.inject({ method: 'GET', url: `/api/v1/hours/report.xlsx?${query}`, headers: await ctx.as('rh@demo.test') });
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['content-disposition']).toContain('horas_2026-12-14_2026-12-15.xlsx');
  const ExcelJS = (await import('exceljs')).default;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(res.rawPayload as never);
  const summary = book.getWorksheet('Resumen')!;
  const rows = summary.getRows(5, 2)!.map((row) => [row.getCell(2).value, row.getCell(3).value, row.getCell(4).value, row.getCell(5).value]);
  expect(rows).toEqual([['Beto', 16, 0, 16], ['Ana', 16, 16, 0]]);
  expect(book.getWorksheet('Detalle por día')!.rowCount).toBe(5);
  expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/hours/report.xlsx?${query}`, headers: await ctx.as('ana@demo.test') })).statusCode).toBe(403);
});
