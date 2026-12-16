import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { configureSqlite, createPrisma } from '../../db.js';
import { sealPunches, verifyChain } from './seal.js';

async function fresh() {
  const directory = await mkdtemp(join(tmpdir(), 'relo-seal-'));
  const path = join(directory, 'test.sqlite');
  const migrations = new URL('../../../prisma/migrations/', import.meta.url);
  const folders = (await readdir(migrations, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const initial = new DatabaseSync(path);
  for (const folder of folders) initial.exec(await readFile(new URL(`${folder}/migration.sql`, migrations), 'utf8'));
  initial.close();
  const db = createPrisma(pathToFileURL(path).href);
  await configureSqlite(db);
  const company = await db.company.create({ data: { name: 'Empresa', legalName: 'Empresa SA de CV', employerRegistration: 'Y1234567101' } });
  const branch = await db.branch.create({ data: { companyId: company.id, name: 'Matriz', lat: 19.4, lng: -99.1 } });
  const employee = await db.employee.create({ data: { companyId: company.id, branchId: branch.id, number: '1', name: 'Ana', dailySalary: 300, curp: 'GAPA900101MDFRRN09', jobTitle: 'Cajera' } });
  const base = { companyId: company.id, employeeId: employee.id, branchId: branch.id, status: 'OK' as const };
  for (let i = 0; i < 3; i++) await db.punch.create({ data: { ...base, type: i % 2 ? 'OUT' : 'IN', at: new Date(Date.UTC(2026, 11, 15, 9 + i)) } });
  return { db, path, base };
}

it('sella las checadas en cadena y la comprobación detecta si una se cambia', async () => {
  const { db, base } = await fresh();
  expect(await sealPunches(db)).toBe(3);
  expect(await sealPunches(db)).toBe(0);
  expect(await verifyChain(db)).toMatchObject({ total: 3, sealed: 3, ok: true });
  // La base rechaza cambiar o borrar lo que define una checada, y la bitácora.
  const first = await db.punch.findFirstOrThrow({ orderBy: { chainSeq: 'asc' } });
  await expect(db.punch.update({ where: { id: first.id }, data: { at: new Date() } })).rejects.toThrow();
  await expect(db.punch.delete({ where: { id: first.id } })).rejects.toThrow();
  await expect(db.punch.update({ where: { id: first.id }, data: { chainHash: 'x' } })).rejects.toThrow();
  await db.auditLog.create({ data: { companyId: base.companyId, action: 'prueba', entity: 'Punch' } });
  await expect(db.auditLog.deleteMany({})).rejects.toThrow();
  // Ninguno de esos intentos cambió nada.
  expect(await db.punch.count()).toBe(3);
  expect(await verifyChain(db)).toMatchObject({ ok: true });
  // Lo permitido sigue funcionando: revisión y purga de ubicación.
  await expect(db.punch.update({ where: { id: first.id }, data: { status: 'REJECTED', lat: null } })).resolves.toBeTruthy();
  // Quien manipule el archivo saltándose los candados queda en evidencia.
  await db.$executeRawUnsafe('INSERT INTO integrity_override (id) VALUES (1)');
  await db.punch.update({ where: { id: first.id }, data: { at: new Date(Date.UTC(2026, 11, 15, 5)) } });
  expect(await verifyChain(db)).toMatchObject({ ok: false, brokenAtSeq: 1, reason: 'Una checada fue modificada' });
  await db.punch.delete({ where: { id: (await db.punch.findFirstOrThrow({ where: { chainSeq: 2 } })).id } });
  await db.punch.update({ where: { id: first.id }, data: { at: new Date(Date.UTC(2026, 11, 15, 9)) } });
  expect(await verifyChain(db)).toMatchObject({ ok: false, brokenAtSeq: 2, reason: 'Falta una checada en la cadena (fue borrada)' });
  await db.$disconnect();
});
