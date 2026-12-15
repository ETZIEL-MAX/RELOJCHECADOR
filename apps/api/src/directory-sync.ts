import type { PrismaClient } from './db.js';
import type { DirectoryClient } from './directory-client.js';
import { currentDirectoryKeys } from './modules/auth/access.routes.js';

export interface SyncOptions {
  client: DirectoryClient;
  db: PrismaClient;
  company: string;
  fingerprint: string;
  port: number;
  log: { info: (obj: object, msg: string) => void; warn: (obj: object, msg: string) => void };
  /** Cada cuánto se vuelve a avisar cuando todo va bien. */
  everyMs?: number;
  /** Espera antes de reintentar cuando falla (sin internet, VPS caído). */
  retryMs?: number;
}

/** Mantiene al día el directorio: huella del servidor y claves vigentes. Reintenta solo si no hay internet. */
export function startDirectorySync({ client, db, company, fingerprint, port, log, everyMs = 600_000, retryMs = 30_000 }: SyncOptions) {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  async function run() {
    let delay = everyMs;
    try {
      await client.publishServer({ fingerprint, port });
      await client.publishKeys(await currentDirectoryKeys(db, company));
      log.info({}, 'directorio al día');
    } catch (error) {
      delay = retryMs;
      log.warn({ err: error }, 'no se pudo actualizar el directorio; se reintenta');
    }
    if (!stopped) { timer = setTimeout(run, delay); timer.unref(); }
  }
  void run();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
