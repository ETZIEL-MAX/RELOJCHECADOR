// Parámetros OWASP para argon2id (m=19 MiB, t=2, p=1).
export async function hashPassword(plain: string): Promise<string> {
  if (process.platform === 'android') {
    const { hashAndroidPassword } = await import('./password-android.js');
    return hashAndroidPassword(plain);
  }
  const { default: argon2 } = await import('argon2');
  return argon2.hash(plain, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    if (process.platform === 'android') {
      const { verifyAndroidPassword } = await import('./password-android.js');
      return verifyAndroidPassword(hash, plain);
    }
    const { default: argon2 } = await import('argon2');
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}
