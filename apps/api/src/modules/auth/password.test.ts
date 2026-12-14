import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.js';
import { hashAndroidPassword, verifyAndroidPassword } from './password-android.js';

describe('password', () => {
  it('genera un hash argon2id distinto de la contraseña', async () => {
    const h = await hashPassword('Secreto#2026');
    expect(h).not.toContain('Secreto#2026');
    expect(h.startsWith('$argon2id$')).toBe(true);
  });

  it('verifica la contraseña correcta y rechaza la incorrecta', async () => {
    const h = await hashPassword('Secreto#2026');
    expect(await verifyPassword(h, 'Secreto#2026')).toBe(true);
    expect(await verifyPassword(h, 'otra')).toBe(false);
  });

  it('Android y la implementación existente verifican las mismas contraseñas', async () => {
    const password = 'Contraseña#2026🔐';
    const native = await hashPassword(password);
    const portable = await hashAndroidPassword(password);
    expect(await verifyAndroidPassword(native, password)).toBe(true);
    expect(await verifyPassword(portable, password)).toBe(true);
    expect(await verifyAndroidPassword(native, 'incorrecta')).toBe(false);
    expect(await verifyAndroidPassword('inválido', password)).toBe(false);
  });

  it('devuelve false con un hash corrupto en vez de lanzar', async () => {
    expect(await verifyPassword('no-es-hash', 'x')).toBe(false);
  });
});
