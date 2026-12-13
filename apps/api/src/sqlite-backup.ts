import { backup, DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { defaultDatabaseUrl, sqlitePath } from './sqlite-file.js';

const output = process.argv[2];
if (!output) throw new Error('Indica dónde guardar el archivo de respaldo');
const destination = resolve(output);
if (existsSync(destination)) throw new Error('El archivo de respaldo ya existe');
const database = new DatabaseSync(sqlitePath(process.env.DATABASE_URL ?? defaultDatabaseUrl), { readOnly: true });
try {
  await backup(database, destination);
} finally {
  database.close();
}
