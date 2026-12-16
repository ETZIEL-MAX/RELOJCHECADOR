import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const MAGIC = Buffer.from('RELOBK1');
const KEEP = 30;
export const backupName = /^relo-\d{8}-\d{4}\.sqlite\.enc$/;

/** Carpeta de respaldos: `BACKUP_DIR` (por ejemplo una memoria USB o un disco aparte) o `backups` junto a la base. */
export function backupDirectory(databasePath: string, override = process.env.BACKUP_DIR) {
  return override?.trim() ? override.trim() : join(dirname(databasePath), 'backups');
}

/** Clave de cifrado de los respaldos: `BACKUP_KEY` o un archivo que se crea la primera vez y queda fuera de la carpeta de respaldos. */
export function backupKey(databasePath: string, fromEnv = process.env.BACKUP_KEY): Buffer {
  if (fromEnv) {
    const key = Buffer.from(fromEnv, 'base64url');
    if (key.length !== 32) throw new Error('BACKUP_KEY debe ser de 32 bytes en base64url');
    return key;
  }
  const file = join(dirname(databasePath), 'backup.key');
  if (existsSync(file)) return Buffer.from(readFileSync(file, 'utf8').trim(), 'base64url');
  const key = randomBytes(32);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, key.toString('base64url'), { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* en Windows no aplica */ }
  return key;
}

export function encryptBackup(plain: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decryptBackup(file: Buffer, key: Buffer): Buffer {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('El archivo no es un respaldo de RELOchecador');
  const iv = file.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = file.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(file.subarray(MAGIC.length + 28)), decipher.final()]);
  } catch {
    throw new Error('La clave no corresponde a este respaldo o el archivo está dañado');
  }
}

const stamp = (now: Date) => now.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

/** Copia consistente de la base (sin detener el servidor), cifrada; conserva solo los últimos respaldos. */
export async function createEncryptedBackup(databasePath: string, now = new Date(), directory = backupDirectory(databasePath), key = backupKey(databasePath)) {
  mkdirSync(directory, { recursive: true });
  const name = `relo-${stamp(now)}.sqlite.enc`;
  const temp = join(directory, `.${name}.tmp`);
  const source = new DatabaseSync(databasePath, { readOnly: true });
  try { await backup(source, temp); } finally { source.close(); }
  try {
    writeFileSync(join(directory, name), encryptBackup(readFileSync(temp), key));
  } finally {
    rmSync(temp, { force: true });
  }
  const old = listBackups(directory).slice(KEEP);
  for (const item of old) rmSync(join(directory, item.name), { force: true });
  return name;
}

export function listBackups(directory: string) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter((name) => backupName.test(name)).sort().reverse()
    .map((name) => ({ name, size: statSync(join(directory, name)).size, createdAt: statSync(join(directory, name)).mtime.toISOString() }));
}
