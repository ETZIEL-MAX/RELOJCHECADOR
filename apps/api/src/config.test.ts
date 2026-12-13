import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const base = {
  DATABASE_URL: 'file:./data/test.sqlite',
  JWT_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('aplica valores por defecto', () => {
    const c = loadConfig(base);
    expect(c.PORT).toBe(3000);
    expect(c.HOST).toBe('0.0.0.0');
    expect(c.NODE_ENV).toBe('development');
    expect(c.JWT_EXPIRES_IN).toBe('8h');
  });

  it('convierte PORT a número', () => {
    expect(loadConfig({ ...base, PORT: '8080' }).PORT).toBe(8080);
  });

  it('exige un JWT_SECRET de al menos 32 caracteres', () => {
    expect(() => loadConfig({ ...base, JWT_SECRET: 'corto' })).toThrow(/JWT_SECRET/);
  });

  it('usa un archivo SQLite local por defecto y rechaza URLs de servidor', () => {
    expect(loadConfig({ JWT_SECRET: base.JWT_SECRET }).DATABASE_URL).toBe('file:./data/relochecador.sqlite');
    expect(() => loadConfig({ ...base, DATABASE_URL: 'postgresql://localhost/demo' })).toThrow(/DATABASE_URL/);
  });

  it('separa CORS_ORIGIN por comas', () => {
    expect(loadConfig({ ...base, CORS_ORIGIN: 'https://a.mx, https://b.mx' }).CORS_ORIGIN).toEqual([
      'https://a.mx',
      'https://b.mx',
    ]);
  });
});
