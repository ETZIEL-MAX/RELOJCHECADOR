import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadOrCreateTls } from './tls-store.js';

const names = ['localhost', '127.0.0.1'];

describe('certificado guardado en la tablet', () => {
  it('lo crea la primera vez y escribe su huella para que la app la anuncie', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'tls-')), 'tls');
    const made = loadOrCreateTls(dir, names);
    expect(readFileSync(join(dir, 'fingerprint.txt'), 'utf8')).toBe(made.fingerprint);
    expect(existsSync(join(dir, 'key.pem'))).toBe(true);
    if (process.platform !== 'win32') expect(statSync(join(dir, 'key.pem')).mode & 0o077).toBe(0);
  });
  it('lo reutiliza al reiniciar: la huella que ya conocen los teléfonos no cambia', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'tls-')), 'tls');
    const first = loadOrCreateTls(dir, names);
    const second = loadOrCreateTls(dir, names);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(second.cert).toBe(first.cert);
  });
  it('lo cambia solo cuando está por vencer', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'tls-')), 'tls');
    const first = loadOrCreateTls(dir, names, new Date('2026-01-01T00:00:00Z'));
    expect(loadOrCreateTls(dir, names, new Date('2035-01-01T00:00:00Z')).fingerprint).toBe(first.fingerprint);
    const renewed = loadOrCreateTls(dir, names, new Date('2036-06-01T00:00:00Z'));
    expect(renewed.fingerprint).not.toBe(first.fingerprint);
    expect(readFileSync(join(dir, 'fingerprint.txt'), 'utf8')).toBe(renewed.fingerprint);
  });
  it('si los archivos están dañados, crea uno nuevo en vez de fallar', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'tls-')), 'tls');
    const first = loadOrCreateTls(dir, names);
    writeFileSync(join(dir, 'cert.pem'), 'basura');
    expect(loadOrCreateTls(dir, names).fingerprint).not.toBe(first.fingerprint);
  });
});
