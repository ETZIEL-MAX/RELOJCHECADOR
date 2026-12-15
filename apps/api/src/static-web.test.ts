import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { beforeAll, describe, expect, it } from 'vitest';
import { registerStaticWeb } from './static-web.js';

let app: ReturnType<typeof Fastify>;

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'web-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'index.html'), '<html>inicio</html>');
  writeFileSync(join(root, 'sw.js'), 'self.skipWaiting()');
  writeFileSync(join(root, 'assets', 'index-abc.js'), 'console.log(1)');
  writeFileSync(join(root, 'assets', 'style.css'), 'a{}');
  writeFileSync(join(tmpdir(), 'secreto.txt'), 'no debe salir');
  app = Fastify();
  app.get('/api/v1/algo', async () => ({ ok: true }));
  registerStaticWeb(app, root);
  await app.ready();
});

describe('pantallas web desde el propio servidor', () => {
  it('entrega el inicio y cualquier ruta de la app (la app decide qué pantalla mostrar)', async () => {
    for (const url of ['/', '/panel', '/checar', '/panel?seccion=tablets']) {
      const res = await app.inject({ url });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.body).toContain('inicio');
    }
  });
  it('entrega los archivos con su tipo y los de assets se guardan en caché', async () => {
    const js = await app.inject({ url: '/assets/index-abc.js' });
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.headers['cache-control']).toContain('immutable');
    expect((await app.inject({ url: '/assets/style.css' })).headers['content-type']).toContain('text/css');
  });
  it('el inicio y el service worker nunca se guardan en caché', async () => {
    expect((await app.inject({ url: '/' })).headers['cache-control']).toBe('no-cache');
    expect((await app.inject({ url: '/sw.js' })).headers['cache-control']).toBe('no-cache');
  });
  it('permite cámara y ubicación solo a la propia página', async () => {
    const res = await app.inject({ url: '/' });
    expect(res.headers['permissions-policy']).toBe('camera=(self), geolocation=(self), microphone=()');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("img-src 'self' data: blob: https:");
  });
  it('un archivo que no existe da 404 y la API no se confunde con una pantalla', async () => {
    expect((await app.inject({ url: '/assets/no-existe.js' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v1/no-existe' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v1/algo' })).json()).toEqual({ ok: true });
  });
  it('no deja salir de la carpeta', async () => {
    for (const url of ['/../secreto.txt', '/%2e%2e/secreto.txt', '/assets/..%2f..%2fsecreto.txt', '/..%5csecreto.txt', '/%00']) {
      const res = await app.inject({ url });
      expect(res.body).not.toContain('no debe salir');
    }
  });
  it('responde HEAD sin cuerpo', async () => {
    const res = await app.inject({ method: 'HEAD', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('');
  });
});
