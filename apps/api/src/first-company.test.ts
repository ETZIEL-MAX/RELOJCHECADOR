import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPrisma, type PrismaClient } from './db.js';
import { adminEmail, ensureCompany, takePendingAdmin } from './first-company.js';
import { verifyPassword } from './modules/auth/password.js';
import { migrate } from './sqlite-migrate.js';

const migrations = fileURLToPath(new URL('../prisma/migrations', import.meta.url));
const input = { name: 'Empresa de prueba', email: 'Admin@Prueba.mx ', password: 'Clave-de-prueba-1' };
let dir: string;
let db: PrismaClient;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relo-company-'));
  const database = join(dir, 'data.sqlite');
  migrate(database, migrations);
  db = createPrisma(pathToFileURL(database).href);
});
afterEach(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

describe('ensureCompany', () => {
  it('crea empresa, ajustes, reglas y administrador en una base vacía', async () => {
    await ensureCompany(db, input);
    const company = await db.company.findFirstOrThrow({ include: { settings: true } });
    expect(company.name).toBe('Empresa de prueba');
    expect(company.settings).not.toBeNull();
    expect(await db.payrollRuleSet.count({ where: { companyId: company.id, version: 1 } })).toBe(1);
    const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@prueba.mx' } });
    expect(admin.role).toBe('ADMIN');
    expect(await verifyPassword(admin.passwordHash, input.password)).toBe(true);
  });

  it('no crea nada ni cambia la contraseña en la segunda llamada', async () => {
    await ensureCompany(db, input);
    await ensureCompany(db, { name: 'Otra', email: 'otro@prueba.mx', password: 'Otra-clave-segura-2' });
    expect(await db.company.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
    const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@prueba.mx' } });
    expect(await verifyPassword(admin.passwordHash, input.password)).toBe(true);
  });

  it('rechaza una contraseña de menos de 12 caracteres sin crear nada', async () => {
    await expect(ensureCompany(db, { ...input, password: 'corta' })).rejects.toThrow(/12/);
    expect(await db.company.count()).toBe(0);
  });
});

describe('cuenta de RH pendiente (la crea la persona al registrar la tablet)', () => {
  it('lee la cuenta, la usa para crear la empresa y borra el archivo con la contraseña', async () => {
    const file = join(dir, 'pending-admin.json');
    writeFileSync(file, JSON.stringify({ email: 'rh@empresa.mx', password: 'Mi-clave-de-RH-2026' }));
    const pending = takePendingAdmin(file);
    expect(pending).toEqual({ email: 'rh@empresa.mx', password: 'Mi-clave-de-RH-2026' });
    expect(existsSync(file)).toBe(false);
    await ensureCompany(db, { name: 'Empresa', ...pending! });
    const admin = await db.user.findUniqueOrThrow({ where: { email: 'rh@empresa.mx' } });
    expect(await verifyPassword(admin.passwordHash, 'Mi-clave-de-RH-2026')).toBe(true);
  });

  it('sin archivo no hay cuenta pendiente, y un archivo dañado se ignora sin romper el arranque', () => {
    expect(takePendingAdmin(join(dir, 'no-existe.json'))).toBeNull();
    const broken = join(dir, 'roto.json');
    writeFileSync(broken, '{no es json');
    expect(takePendingAdmin(broken)).toBeNull();
  });

  it('adminEmail devuelve el correo del administrador para mostrarlo en la tablet', async () => {
    expect(await adminEmail(db)).toBeNull();
    await ensureCompany(db, input);
    expect(await adminEmail(db)).toBe('admin@prueba.mx');
  });
});
