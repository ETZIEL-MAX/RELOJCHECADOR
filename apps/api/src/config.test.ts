import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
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

  it('exige DATABASE_URL', () => {
    const { DATABASE_URL: _omit, ...rest } = base;
    expect(() => loadConfig(rest)).toThrow(/DATABASE_URL/);
  });

  it('separa CORS_ORIGIN por comas', () => {
    expect(loadConfig({ ...base, CORS_ORIGIN: 'https://a.mx, https://b.mx' }).CORS_ORIGIN).toEqual([
      'https://a.mx',
      'https://b.mx',
    ]);
  });
});
