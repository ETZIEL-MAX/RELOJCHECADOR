import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadConfig } from '../../config.js';
import { createPrisma, type PrismaClient } from '../../db.js';
import type { DirectoryClient, DirectoryKey } from '../../directory-client.js';
import { ensureCompany } from '../../first-company.js';
import { migrate } from '../../sqlite-migrate.js';
import { accessKeyHash } from './access-key.js';
import { PrismaUserRepository } from './user.repository.prisma.js';

let dir: string;
let db: PrismaClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let hr: { authorization: string };
let employeeId: string;
let branchId: string;
const published: DirectoryKey[][] = [];
const directory: DirectoryClient = {
  publishServer: async () => undefined,
  publishKeys: async (keys) => { published.push(keys); },
};
const origin = { origin: 'http://localhost:5173' };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'relo-access-'));
  const database = join(dir, 'data.sqlite');
  migrate(database, fileURLToPath(new URL('../../../prisma/migrations', import.meta.url)));
  db = createPrisma(pathToFileURL(database).href);
  await ensureCompany(db, { name: 'Empresa de prueba', email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' });
  const { id: companyId } = await db.company.findFirstOrThrow();
  branchId = (await db.branch.create({ data: { companyId, name: 'Centro', lat: 19.4, lng: -99.1 } })).id;
  employeeId = (await db.employee.create({ data: { companyId, number: '0001', name: 'Ana Pérez', branchId, dailySalary: 300 } })).id;
  app = await buildApp({
    config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', JWT_SECRET: 'clave-de-prueba-de-al-menos-32-caracteres', DIRECTORY_COMPANY: 'test' }),
    db, users: new PrismaUserRepository(db), directory,
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' } });
  hr = { authorization: `Bearer ${login.json().accessToken}` };
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const issue = (payload: object) => app.inject({ method: 'POST', url: '/api/v1/access-keys', headers: hr, payload });
let caller = 0;
// Cada llamada sale de una IP distinta para no chocar con el límite de intentos por minuto.
const redeem = (key: string, deviceId = 'telefono-de-ana-1', pin?: string) => app.inject({
  method: 'POST', url: '/api/v1/access/redeem', headers: origin, payload: { key, deviceId, ...(pin ? { pin } : {}) }, remoteAddress: `10.9.0.${(caller += 1)}`,
});

describe('claves de acceso de empleados y sucursales', () => {
  it('solo RH genera claves', async () => {
    const anonymous = await app.inject({ method: 'POST', url: '/api/v1/access-keys', payload: { kind: 'EMPLOYEE', employeeId } });
    expect(anonymous.statusCode).toBe(401);
  });

  it('RH ve el nombre de la empresa que debe escribir el empleado', async () => {
    expect((await app.inject({ url: '/api/v1/access-info', headers: hr })).json()).toEqual({ empresa: 'test', publicUrl: null });
  });

  it('RH genera la clave de un empleado, se muestra una sola vez y se publica en el directorio', async () => {
    const response = await issue({ kind: 'EMPLOYEE', employeeId });
    expect(response.statusCode).toBe(201);
    const issued = response.json();
    expect(issued).toMatchObject({ kind: 'EMPLOYEE', label: 'Ana Pérez', employeeId, linked: false });
    expect(issued.key).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(published.at(-1)).toContainEqual({ id: issued.id, hash: accessKeyHash('test', issued.key), role: 'telefono', label: 'Ana Pérez', branchId: null });

    const list = await app.inject({ url: '/api/v1/access-keys', headers: hr });
    expect(list.json()).toHaveLength(1);
    expect(JSON.stringify(list.json())).not.toContain(issued.key);
  });

  it('el empleado entra con su clave y la sesión dura meses', async () => {
    const { key } = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    const response = await redeem(key);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ kind: 'EMPLOYEE', user: { name: 'Ana Pérez', role: 'EMPLOYEE' } });
    const cookie = response.cookies.find((c) => c.name === 'relo-session')!;
    expect(cookie.maxAge).toBeGreaterThan(60 * 86_400);
    const me = await app.inject({ url: '/api/v1/auth/me', cookies: { 'relo-session': cookie.value } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ name: 'Ana Pérez', role: 'EMPLOYEE' });
  });

  it('la clave se queda ligada al primer equipo, pero ese equipo puede volver a entrar', async () => {
    const { key } = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    expect((await redeem(key, 'equipo-uno-123')).statusCode).toBe(200);
    expect((await redeem(key, 'equipo-dos-456')).statusCode).toBe(409);
    expect((await redeem(key, 'equipo-uno-123')).statusCode).toBe(200);
    const list = (await app.inject({ url: '/api/v1/access-keys', headers: hr })).json();
    expect(list.find((k: { linked: boolean }) => k.linked)).toBeTruthy();
  });

  it('el enlace de un solo uso vence a las 48 horas si nadie lo usa', async () => {
    const issued = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    const hours = (new Date(issued.expiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThanOrEqual(48);
    await db.accessKey.update({ where: { id: issued.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const late = await redeem(issued.key);
    expect(late.statusCode).toBe(401);
    expect(late.json().message).toMatch(/venci/i);
  });

  it('una vez que un teléfono la usó, queda guardado y ya no vence', async () => {
    const issued = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    expect((await redeem(issued.key, 'telefono-guardado-1')).statusCode).toBe(200);
    await db.accessKey.update({ where: { id: issued.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await redeem(issued.key, 'telefono-guardado-1')).statusCode).toBe(200);
    expect((await redeem(issued.key, 'otro-telefono-22')).statusCode).toBe(409);
    const row = (await app.inject({ url: '/api/v1/access-keys', headers: hr })).json().find((k: { id: string }) => k.id === issued.id);
    expect(row.expiresAt).toBeNull();
  });

  it('con PIN: el enlace solo entra con el PIN de 6 dígitos que RH da aparte, y se pide una sola vez', async () => {
    const issued = (await issue({ kind: 'EMPLOYEE', employeeId, withPin: true })).json();
    expect(issued.pin).toMatch(/^\d{6}$/);
    expect(JSON.stringify((await app.inject({ url: '/api/v1/access-keys', headers: hr })).json())).not.toContain(issued.pin);
    const missing = await redeem(issued.key, 'iphone-con-pin-1');
    expect(missing.statusCode).toBe(428);
    const wrong = await redeem(issued.key, 'iphone-con-pin-1', issued.pin === '000000' ? '111111' : '000000');
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().message).toMatch(/4 intentos/);
    expect((await redeem(issued.key, 'iphone-con-pin-1', issued.pin)).statusCode).toBe(200);
    // ya guardado: el mismo teléfono vuelve a entrar sin PIN, otro no
    expect((await redeem(issued.key, 'iphone-con-pin-1')).statusCode).toBe(200);
    expect((await redeem(issued.key, 'otro-iphone-222', issued.pin)).statusCode).toBe(409);
  });

  it('sin pedir PIN el enlace sigue funcionando solo con la clave', async () => {
    const issued = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    expect(issued.pin).toBeNull();
    expect((await redeem(issued.key, 'iphone-sin-pin-1')).statusCode).toBe(200);
  });

  it('5 PIN equivocados anulan el enlace aunque después se acierte', async () => {
    const issued = (await issue({ kind: 'EMPLOYEE', employeeId, withPin: true })).json();
    const wrong = issued.pin === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i += 1) expect((await redeem(issued.key, 'atacante-iphone-1', wrong)).statusCode).toBe(401);
    const after = await redeem(issued.key, 'iphone-con-pin-1', issued.pin);
    expect(after.statusCode).toBe(401);
    expect(after.json().message).toMatch(/anul|nuevo/i);
  });

  it('una clave inventada no entra', async () => {
    expect((await redeem('ZZZZ-ZZZZ-ZZZZ')).statusCode).toBe(401);
  });

  it('sin la página del propio servidor no se acepta (evita que otro sitio ligue una clave)', async () => {
    const { key } = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    const response = await app.inject({ method: 'POST', url: '/api/v1/access/redeem', payload: { key, deviceId: 'telefono-de-ana-1' } });
    expect(response.statusCode).toBe(403);
  });

  it('generar otra clave para el mismo empleado anula la anterior y su sesión', async () => {
    const first = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    const session = (await redeem(first.key, 'equipo-viejo-1')).cookies.find((c) => c.name === 'relo-session')!;
    const second = (await issue({ kind: 'EMPLOYEE', employeeId })).json();
    expect((await redeem(first.key, 'equipo-viejo-1')).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/v1/auth/me', cookies: { 'relo-session': session.value } })).statusCode).toBe(401);
    expect((await redeem(second.key, 'equipo-nuevo-1')).statusCode).toBe(200);
    expect(published.at(-1)!.some((k) => k.id === first.id)).toBe(false);
  });

  it('la tablet fija se liga a su sucursal con la clave y recibe su pase de dispositivo', async () => {
    const issued = (await issue({ kind: 'BRANCH', branchId })).json();
    expect(issued).toMatchObject({ kind: 'BRANCH', label: 'Centro', branchId });
    expect(published.at(-1)).toContainEqual(expect.objectContaining({ id: issued.id, role: 'tablet', branchId }));
    const response = await redeem(issued.key, 'tablet-centro-1');
    expect(response.statusCode).toBe(200);
    const { deviceToken, branch } = response.json();
    expect(branch).toEqual({ id: branchId, name: 'Centro' });
    const device = await db.device.findFirstOrThrow({ where: { branchId } });
    expect(device).toMatchObject({ locationMode: 'FIXED', active: true, name: 'Centro' });
    // El mismo equipo vuelve a entrar: recibe un pase nuevo y no se duplica el dispositivo.
    const again = (await redeem(issued.key, 'tablet-centro-1')).json();
    expect(again.deviceToken).not.toBe(deviceToken);
    expect(await db.device.count({ where: { branchId } })).toBe(1);
  });

  it('RH puede revocar una clave y el equipo deja de entrar', async () => {
    const issued = (await issue({ kind: 'BRANCH', branchId })).json();
    await redeem(issued.key, 'tablet-centro-2');
    const revoked = await app.inject({ method: 'DELETE', url: `/api/v1/access-keys/${issued.id}`, headers: hr });
    expect(revoked.statusCode).toBe(204);
    expect((await redeem(issued.key, 'tablet-centro-2')).statusCode).toBe(401);
    const device = await db.device.findFirst({ where: { id: (await db.accessKey.findUniqueOrThrow({ where: { id: issued.id } })).deviceRecordId! } });
    expect(device?.active).toBe(false);
  });

  it('no genera claves de empleados dados de baja', async () => {
    const { companyId } = await db.employee.findUniqueOrThrow({ where: { id: employeeId } });
    const gone = await db.employee.create({ data: { companyId, number: '0099', name: 'Baja', branchId, dailySalary: 1, active: false } });
    expect((await issue({ kind: 'EMPLOYEE', employeeId: gone.id })).statusCode).toBe(404);
  });
});
