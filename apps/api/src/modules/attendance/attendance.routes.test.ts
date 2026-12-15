import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ExcelJS from 'exceljs';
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
let auth: { authorization: string };
let north: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'relo-attendance-'));
  const database = join(dir, 'data.sqlite');
  migrate(database, fileURLToPath(new URL('../../../prisma/migrations', import.meta.url)));
  db = createPrisma(pathToFileURL(database).href);
  await ensureCompany(db, { name: 'Empresa de prueba', email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' });
  const { id: companyId } = await db.company.findFirstOrThrow();
  const branch = (name: string) => db.branch.create({ data: { companyId, name, lat: 19.4, lng: -99.1 } });
  north = (await branch('Norte')).id;
  const south = (await branch('Sur')).id;
  const schedule = await db.schedule.create({ data: { companyId, name: 'Diario', days: { create: [0, 1, 2, 3, 4, 5, 6]
    .map((weekday) => ({ weekday, inTime: '09:00', outTime: '18:00', breakMin: 60 })) } } });
  const employee = (number: string, name: string, branchId: string) =>
    db.employee.create({ data: { companyId, number, name, branchId, dailySalary: 300, scheduleId: schedule.id } });
  const ana = await employee('0001', 'Ana Ejemplo', north);
  await employee('0002', 'Luis Ejemplo', south);
  // 09:20 en Ciudad de México (UTC-6).
  await db.punch.create({ data: { companyId, employeeId: ana.id, branchId: north, type: 'IN', at: new Date('2026-12-07T15:20:00Z'), status: 'OK' } });
  app = await buildApp({
    config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', JWT_SECRET: 'clave-de-prueba-de-al-menos-32-caracteres' }),
    db, users: new PrismaUserRepository(db),
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'admin@prueba.mx', password: 'Clave-de-prueba-1' } });
  auth = { authorization: `Bearer ${login.json().accessToken}` };
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const range = 'start=2026-12-07&end=2026-12-08';

describe('tablero de asistencia', () => {
  it('devuelve el estado de cada empleado por día', async () => {
    const response = await app.inject({ url: `/api/v1/reports/attendance?${range}`, headers: auth });
    expect(response.statusCode).toBe(200);
    const report = response.json();
    expect(report.dates).toEqual(['2026-12-07', '2026-12-08']);
    expect(report.branches.map((b: { name: string }) => b.name)).toEqual(['Norte', 'Sur']);
    expect(report.employees[0]).toMatchObject({ number: '0001', branchId: north });
    expect(report.employees[0].days[0]).toMatchObject({ status: 'LATE', firstIn: '09:20', lateMin: 20 });
  });

  it('pide sesión', async () => {
    expect((await app.inject({ url: `/api/v1/reports/attendance?${range}` })).statusCode).toBe(401);
  });

  it('descarga el Excel solo de la sucursal elegida', async () => {
    const response = await app.inject({ url: `/api/v1/reports/asistencia.xlsx?${range}&branchId=${north}`, headers: auth });
    expect(response.statusCode).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(response.rawPayload as unknown as ArrayBuffer);
    const sheet = book.getWorksheet('Resumen')!;
    const text = JSON.stringify(sheet.getSheetValues());
    expect(text).toContain('Ana Ejemplo');
    expect(text).not.toContain('Luis Ejemplo');
    expect(text).toContain('Norte');
    expect(book.getWorksheet('Detalle')!.getRow(2).values).toContain('Retardo');
  });
});
