import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from './sqlite-migrate.js';

const realMigrations = fileURLToPath(new URL('../prisma/migrations', import.meta.url));
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relo-migrate-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function query(path: string, sql: string) {
  const db = new DatabaseSync(path);
  try {
    return db.prepare(sql).all() as Record<string, unknown>[];
  } finally {
    db.close();
  }
}

describe('migrate', () => {
  it('aplica las migraciones en orden sobre una base vacía', () => {
    const database = join(dir, 'a.sqlite');
    expect(migrate(database, realMigrations)).toEqual([
      '20261213120000_sqlite_inicial',
      '20261213160000_checador_evidencia_consentimiento',
      '20261213174500_checadas_idempotentes',
      '20261214160000_idempotencia_empresa',
      '20261215120000_claves_de_acceso',
      '20261215140000_reglamento_interno',
      '20261215180000_confirmacion_horas',
      '20261215220000_enlace_un_solo_uso',
      '20261216090000_checada_con_pin',
      '20261216120000_norma_asistencia_datos_y_sellos',
      '20261216130000_correcciones_e_incidencias',
    ]);
    expect(query(database, "SELECT name FROM sqlite_master WHERE name = 'att_punches'")).toHaveLength(1);
  });

  it('no repite nada al arrancar otra vez y guarda el checksum que usa Prisma', () => {
    const database = join(dir, 'b.sqlite');
    const applied = migrate(database, realMigrations);
    expect(migrate(database, realMigrations)).toEqual([]);
    const rows = query(database, 'SELECT migration_name, checksum, finished_at FROM _prisma_migrations ORDER BY migration_name');
    expect(rows.map((row) => row.migration_name)).toEqual(applied);
    for (const row of rows) {
      const sql = readFileSync(join(realMigrations, String(row.migration_name), 'migration.sql'));
      expect(row.checksum).toBe(createHash('sha256').update(sql).digest('hex'));
      expect(row.finished_at).not.toBeNull();
    }
  });

  it('no deja cambios a medias si una migración falla, con o sin BEGIN propio', () => {
    for (const [name, sql] of [
      ['con', 'BEGIN;\nCREATE TABLE half (id INTEGER);\nINSERT INTO nope VALUES (1);\nCOMMIT;\n'],
      ['sin', 'CREATE TABLE half (id INTEGER);\nINSERT INTO nope VALUES (1);\n'],
    ] as const) {
      const migrations = join(dir, `m-${name}`);
      mkdirSync(join(migrations, '1_mala'), { recursive: true });
      writeFileSync(join(migrations, '1_mala', 'migration.sql'), sql);
      const database = join(dir, `${name}.sqlite`);
      expect(() => migrate(database, migrations)).toThrow(/1_mala/);
      expect(query(database, "SELECT name FROM sqlite_master WHERE name = 'half'")).toEqual([]);
      expect(query(database, 'SELECT * FROM _prisma_migrations')).toEqual([]);
    }
  });

  it('rehacer una tabla como lo hace Prisma no borra las filas que dependen de ella', () => {
    const migrations = join(dir, 'rehacer');
    const add = (name: string, sql: string) => {
      mkdirSync(join(migrations, name), { recursive: true });
      writeFileSync(join(migrations, name, 'migration.sql'), sql);
    };
    add('1_base', `CREATE TABLE padre (id INTEGER PRIMARY KEY);
CREATE TABLE hijo (id INTEGER PRIMARY KEY, padre INTEGER NOT NULL REFERENCES padre(id) ON DELETE CASCADE);
INSERT INTO padre VALUES (1);
INSERT INTO hijo VALUES (1, 1);`);
    const database = join(dir, 'rehacer.sqlite');
    migrate(database, migrations);
    add('2_rehacer', `PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE new_padre (id INTEGER PRIMARY KEY, nombre TEXT);
INSERT INTO new_padre (id) SELECT id FROM padre;
DROP TABLE padre;
ALTER TABLE new_padre RENAME TO padre;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;`);
    migrate(database, migrations);
    expect(query(database, 'SELECT * FROM hijo')).toHaveLength(1);
  });

  it('rechaza una migración que deja referencias rotas', () => {
    const migrations = join(dir, 'rotas');
    mkdirSync(join(migrations, '1_rota'), { recursive: true });
    writeFileSync(
      join(migrations, '1_rota', 'migration.sql'),
      'CREATE TABLE padre (id INTEGER PRIMARY KEY);\nCREATE TABLE hijo (padre INTEGER REFERENCES padre(id));\nINSERT INTO hijo VALUES (9);',
    );
    const database = join(dir, 'rotas.sqlite');
    expect(() => migrate(database, migrations)).toThrow(/1_rota/);
    expect(query(database, 'SELECT * FROM _prisma_migrations')).toEqual([]);
  });
});
