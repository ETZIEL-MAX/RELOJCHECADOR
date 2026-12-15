import { describe, expect, it } from 'vitest';
import { accessKeyHash, generateAccessKey, normalizeAccessKey } from './access-key.js';

describe('claves de acceso', () => {
  it('genera claves legibles y distintas', () => {
    const keys = new Set(Array.from({ length: 200 }, generateAccessKey));
    expect(keys.size).toBe(200);
    for (const key of keys) expect(key).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });

  it('ignora mayúsculas, guiones y espacios', () => {
    expect(normalizeAccessKey(' abcd-efgh jklm ')).toBe('ABCDEFGHJKLM');
    expect(accessKeyHash('Test', 'abcd efgh-jklm')).toBe(accessKeyHash('test', 'ABCD-EFGH-JKLM'));
  });

  it('da la misma huella que el directorio del VPS', () => {
    // Valor calculado con keyHash('test', 'ABCD-EFGH-JKLM') de deploy/directorio/core.mjs.
    expect(accessKeyHash('test', 'ABCD-EFGH-JKLM')).toBe('0c1131c3bed49f8ce4bc3a8a643dccca7b0aeed17eb7c3f954c77eecc5959cd6');
  });

  it('la huella cambia con la empresa', () => {
    expect(accessKeyHash('a', 'ABCD-EFGH-JKLM')).not.toBe(accessKeyHash('b', 'ABCD-EFGH-JKLM'));
  });
});
