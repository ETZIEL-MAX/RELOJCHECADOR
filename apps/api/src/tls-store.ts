import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { join } from 'node:path';
import { createSelfSigned, type SelfSigned } from './self-signed.js';

const DAYS = 3650;
const RENEW_BEFORE_DAYS = 30;

function write(path: string, text: string) {
  const partial = `${path}.tmp`;
  writeFileSync(partial, text, { mode: 0o600 });
  renameSync(partial, path);
  try { chmodSync(path, 0o600); } catch { /* en Windows no aplica */ }
}

/**
 * El certificado se conserva entre reinicios: los teléfonos guardan su huella al registrarse, así que
 * solo se cambia si falta, está dañado o le quedan menos de 30 días.
 */
export function loadOrCreateTls(directory: string, names: string[], now = new Date()): SelfSigned {
  try {
    const key = readFileSync(join(directory, 'key.pem'), 'utf8');
    const cert = readFileSync(join(directory, 'cert.pem'), 'utf8');
    const parsed = new X509Certificate(cert);
    if (new Date(parsed.validTo).getTime() - now.getTime() > RENEW_BEFORE_DAYS * 86_400_000
      && new Date(parsed.validFrom).getTime() <= now.getTime()) {
      return { key, cert, fingerprint: parsed.fingerprint256.replaceAll(':', '').toLowerCase() };
    }
  } catch { /* falta o está dañado: se crea uno nuevo */ }
  const made = createSelfSigned({ names, days: DAYS, now });
  mkdirSync(directory, { recursive: true });
  write(join(directory, 'key.pem'), made.key);
  write(join(directory, 'cert.pem'), made.cert);
  write(join(directory, 'fingerprint.txt'), made.fingerprint);
  return made;
}
