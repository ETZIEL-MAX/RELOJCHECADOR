import { describe, expect, it } from 'vitest';
import { accessLink, keyFromHash, readStoredAccess, storeAccess } from './access-link.js';

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe('enlace de acceso para iPhone', () => {
  it('arma el enlace con la clave después del # para que no viaje al servidor', () => {
    expect(accessLink('https://taller.reloj.bitcomes.com:8445', 'ABCD-EFGH')).toBe('https://taller.reloj.bitcomes.com:8445/entrar#clave=ABCD-EFGH');
  });
  it('lee la clave del enlace y descarta lo que no parece clave', () => {
    expect(keyFromHash('#clave=ABCD-EFGH')).toBe('ABCD-EFGH');
    expect(keyFromHash('#clave=%20abcd%20')).toBe('abcd');
    expect(keyFromHash('')).toBe('');
    expect(keyFromHash('#otra=1')).toBe('');
  });
  it('recuerda la clave y el identificador del equipo, y los vuelve a leer', () => {
    const storage = memory();
    expect(readStoredAccess(storage)).toBeNull();
    storeAccess(storage, { key: 'K1', deviceId: 'dev-1', kind: 'EMPLOYEE' });
    expect(readStoredAccess(storage)).toEqual({ key: 'K1', deviceId: 'dev-1', kind: 'EMPLOYEE' });
  });
  it('ignora datos guardados que están dañados', () => {
    const storage = memory();
    storage.setItem('relochecador.access', '{no es json');
    expect(readStoredAccess(storage)).toBeNull();
    storage.setItem('relochecador.access', JSON.stringify({ key: 'x' }));
    expect(readStoredAccess(storage)).toBeNull();
  });
});
