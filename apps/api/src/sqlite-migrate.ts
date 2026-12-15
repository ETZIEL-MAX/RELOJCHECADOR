/**
 * Aplica `prisma/migrations` con `node:sqlite`, para equipos donde no existe la herramienta de Prisma.
 * La tabla y los checksums son los de `prisma migrate deploy`: la misma base sirve en PC y en Android.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const historyTable = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "checksum" TEXT NOT NULL,
  "finished_at" DATETIME,
  "migration_name" TEXT NOT NULL,
  "logs" TEXT,
  "rolled_back_at" DATETIME,
  "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
  "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
)`;

export function migrate(databasePath: string, migrationsDir: string): string[] {
  mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  try {
    db.exec(historyTable);
    const done = new Set(
      db
        .prepare('SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')
        .all()
        .map((row) => String(row.name)),
    );
    const pending = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !done.has(entry.name))
      .map((entry) => entry.name)
      .sort();

    for (const name of pending) {
      const bytes = readFileSync(join(migrationsDir, name, 'migration.sql'));
      // La transacción la abre este programa para que el registro y los cambios entren juntos.
      const sql = bytes.toString('utf8').replace(/^\s*(BEGIN|COMMIT)\s*;\s*$/gim, '');
      const started = Date.now();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(sql);
        db.prepare(
          'INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES (?, ?, ?, ?, ?, 1)',
        ).run(randomUUID(), createHash('sha256').update(bytes).digest('hex'), name, started, Date.now());
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw new Error(`Falló la migración ${name}: ${(error as Error).message}`, { cause: error });
      }
    }
    return pending;
  } finally {
    db.close();
  }
}
