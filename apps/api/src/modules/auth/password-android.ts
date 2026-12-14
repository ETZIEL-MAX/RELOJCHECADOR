import { randomBytes } from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';

/** Conserva el formato y los parámetros de Argon2id usados por el servidor existente. */
export function hashAndroidPassword(plain: string): Promise<string> {
  return argon2id({ password: plain, salt: randomBytes(16), parallelism: 1, iterations: 2,
    memorySize: 19_456, hashLength: 32, outputType: 'encoded' });
}

export async function verifyAndroidPassword(hash: string, plain: string): Promise<boolean> {
  try { return await argon2Verify({ hash, password: plain }); }
  catch { return false; }
}
