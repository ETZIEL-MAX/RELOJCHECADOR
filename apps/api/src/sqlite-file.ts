import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDirectory = fileURLToPath(new URL('../', import.meta.url));
export const defaultDatabaseUrl = 'file:./data/relochecador.sqlite';

export function sqlitePath(url: string) {
  if (!url.startsWith('file:') || !url.slice(5) || /[?#]/.test(url)) {
    throw new Error('DATABASE_URL debe apuntar a un archivo local SQLite');
  }
  if (url.startsWith('file://')) return fileURLToPath(url);
  return resolve(appDirectory, url.slice(5));
}
