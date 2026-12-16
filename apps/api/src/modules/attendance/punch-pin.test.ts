import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadConfig } from '../../config.js';
import { createPrisma, type PrismaClient } from '../../db.js';
import { ensureCompany } from '../../first-company.js';
import { migrate } from '../../sqlite-migrate.js';
import { PrismaUserRepository } from '../auth/user.repository.prisma.js';

let dir: string;
let db: PrismaClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let hr: { authorization: string };
let tablet: { 'x-device-token': string };
let ana: string;

const where = { lat: 19.4, lng: -99.1, accuracy: 10 };
const punch = (payload: object, headers: Record<string, string> = tablet) =>
  app.inject({ method: 'POST', url: '/api/v1/punches', headers, payload: { type: 'IN', ...where, ...payload } });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'relo-pin-'));
  const database = join(dir, 'data.sqlite');
  migrate(database, fileURLToPath(new URL('../../../prisma/migrations', import.meta.url)));
  db = createPrisma(pathToFileURL(database).href);
  await ensureCompany(db, { name: 'Empresa de prueba', email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' });
  const { id: companyId } = await db.company.findFirstOrThrow();
  const branch = await db.branch.create({ data: { companyId, name: 'Norte', lat: 19.4, lng: -99.1 } });
  const employee = (number: string, name: string) =>
    db.employee.create({ data: { companyId, number, name, branchId: branch.id, dailySalary: 300 } });
  ana = (await employee('0001', 'Ana Ejemplo')).id;
  await employee('0002', 'Luis Ejemplo');
  app = await buildApp({
    config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', JWT_SECRET: 'clave-de-prueba-de-al-menos-32-caracteres' }),
    db, users: new PrismaUserRepository(db),
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' } });
  hr = { authorization: `Bearer ${login.json().accessToken}` };
  const device = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: hr, payload: { branchId: branch.id, name: 'Tablet' } });
  tablet = { 'x-device-token': device.json().token };
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

describe('checada con PIN (número de empleado)', () => {
  it('no deja checar con PIN a quien RH no lo habilitó', async () => {
    const response = await punch({ pin: '0001', automatic: true, offlineId: randomUUID() });
    expect(response.statusCode).toBe(403);
    expect(await db.punch.count()).toBe(0);
  });

  it('RH lo habilita, lo ve en la lista y la checada queda marcada como PIN', async () => {
    const enabled = await app.inject({ method: 'PATCH', url: `/api/v1/employees/${ana}`, headers: hr, payload: { pinEnabled: true } });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json()).toMatchObject({ number: '0001', pinEnabled: true });
    const list = (await app.inject({ url: '/api/v1/employees', headers: hr })).json() as { number: string; pinEnabled: boolean }[];
    expect(list.map((row) => [row.number, row.pinEnabled])).toEqual([['0001', true], ['0002', false]]);
    expect(await db.auditLog.count({ where: { action: 'employee.pin_enabled', entityId: ana } })).toBe(1);

    const offlineId = randomUUID();
    const first = await punch({ pin: '0001', automatic: true, offlineId });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ employeeNumber: '0001', employeeName: 'Ana Ejemplo', method: 'PIN', status: 'OK', type: 'IN', faceScore: null });
    // Si la señal falla y la tablet reintenta, no se duplica.
    const again = await punch({ pin: '0001', automatic: true, offlineId });
    expect(again.statusCode).toBe(200);
    expect(again.json().id).toBe(first.json().id);
    expect(await db.punch.count()).toBe(1);
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date(first.json().at));
    const listed = (await app.inject({ url: `/api/v1/punches?start=${day}&end=${day}`, headers: hr })).json() as { method: string }[];
    expect(listed.map((row) => row.method)).toEqual(['PIN']);
  });

  it('el PIN de otro empleado que no lo tiene habilitado no sirve', async () => {
    const response = await punch({ pin: '0002', automatic: true, offlineId: randomUUID() });
    expect(response.statusCode).toBe(403);
  });

  it('bloquea el equipo tras varios PIN equivocados, incluso con el PIN correcto', async () => {
    for (let i = 0; i < 3; i++) {
      expect([403, 404]).toContain((await punch({ pin: '9999', type: 'OUT' })).statusCode);
    }
    // El PIN de 0002 (existe pero no está habilitado) es el quinto fallo seguido; después queda bloqueado.
    expect((await punch({ pin: '0002', type: 'OUT' })).statusCode).toBe(403);
    const blocked = await punch({ pin: '0001', type: 'OUT' });
    expect(blocked.statusCode).toBe(429);
    expect(await db.punch.count()).toBe(1);
  });
});
