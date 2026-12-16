/** Uso: tsx src/restore-backup.ts <respaldo.sqlite.enc> <destino.sqlite>  (con BACKUP_KEY o el backup.key de esta instalación). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { backupKey, decryptBackup } from './backup.js';
import { defaultDatabaseUrl, sqlitePath } from './sqlite-file.js';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Indica el respaldo y dónde dejar la base restaurada');
const destination = resolve(output);
if (existsSync(destination)) throw new Error('El destino ya existe; elige otro nombre para no pisar datos');
const key = backupKey(sqlitePath(process.env.DATABASE_URL ?? defaultDatabaseUrl));
writeFileSync(destination, decryptBackup(readFileSync(resolve(input)), key));
console.log(`Base restaurada en ${destination}`);
