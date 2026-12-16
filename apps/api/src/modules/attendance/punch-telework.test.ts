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
import { hashPassword } from '../auth/password.js';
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
  dir = mkdtempSync(join(tmpdir(), 'relo-telework-'));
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
  await db.employee.updateMany({ data: { pinEnabled: true } });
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

describe('teletrabajo', () => {
  const home = { lat: 20.5, lng: -100.4, accuracy: 10 };
  it('desde su teléfono, fuera de la sucursal la checada no queda en OK, pero con un día de teletrabajo registrado sí', async () => {
    const luis = await db.employee.findFirstOrThrow({ where: { number: '0002' } });
    await db.user.create({ data: { companyId: luis.companyId, email: 'luis@prueba.mx', name: 'Luis', role: 'EMPLOYEE', employeeId: luis.id, passwordHash: await hashPassword('Clave-de-prueba-2') } });
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'luis@prueba.mx', password: 'Clave-de-prueba-2' } });
    const phone = { authorization: `Bearer ${login.json().accessToken}` };
    const outside = await punch({ pin: '0002', ...home }, phone);
    expect(outside.statusCode, outside.body).toBe(201);
    expect(outside.json().status).not.toBe('OK');
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date());
    // El trabajador registra su propio día de teletrabajo y queda aprobado al instante.
    const leave = await app.inject({ method: 'POST', url: '/api/v1/leaves', headers: phone, payload: { kind: 'TELEWORK', start: day, end: day } });
    expect(leave.json()).toMatchObject({ kind: 'TELEWORK', status: 'APPROVED' });
    const remote = await punch({ pin: '0002', type: 'OUT', ...home }, phone);
    expect(remote.statusCode, remote.body).toBe(201);
    expect(remote.json().status).toBe('OK');
  });
});
