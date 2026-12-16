import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { test } from 'node:test';
import { createGateway, slugFromHost } from './gateway.mjs';

const fixtures = new URL('../../windows/test/fixtures/', import.meta.url);
const key = readFileSync(new URL('key.pem', fixtures));
const cert = readFileSync(new URL('cert.pem', fixtures));
const fingerprint = new X509Certificate(cert).fingerprint256.replaceAll(':', '').toLowerCase();

test('saca la empresa del nombre del sitio y rechaza lo que no es una empresa', () => {
  assert.equal(slugFromHost('taller-perez.reloj.bitcomes.com:8445', 'reloj.bitcomes.com'), 'taller-perez');
  assert.equal(slugFromHost('TALLER.reloj.bitcomes.com', 'reloj.bitcomes.com'), 'taller');
  assert.equal(slugFromHost('reloj.bitcomes.com:8445', 'reloj.bitcomes.com'), null);
  assert.equal(slugFromHost('a.b.reloj.bitcomes.com', 'reloj.bitcomes.com'), null);
  assert.equal(slugFromHost('x.otro.com', 'reloj.bitcomes.com'), null);
  assert.equal(slugFromHost('-malo.reloj.bitcomes.com', 'reloj.bitcomes.com'), null);
  assert.equal(slugFromHost(undefined, 'reloj.bitcomes.com'), null);
});

async function tablet(seen) {
  const server = https.createServer({ key, cert }, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, host: req.headers.host, origin: req.headers.origin, forwarded: req.headers['x-forwarded-for'], body: Buffer.concat(chunks).toString() });
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'relo=1; Secure; HttpOnly' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port };
}

async function front(gateway, slug = 'taller') {
  const server = http.createServer((req, res) => gateway.handle(req, res, slug, '203.0.113.7'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port };
}
const call = (port, options = {}, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: '/api/v1/auth/login', method: 'GET', ...options }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
  });
  req.on('error', reject); req.end(body);
});

test('reenvía la petición a la tablet con su cuerpo, conserva el sitio y el origen y pone la IP real', async () => {
  const seen = []; const t = await tablet(seen);
  const gateway = createGateway({ lookup: async () => ({ address: '127.0.0.1', port: t.port, fingerprint }) });
  const f = await front(gateway);
  try {
    const res = await call(f.port, { method: 'POST', headers: { host: 'taller.reloj.bitcomes.com:8445', origin: 'https://taller.reloj.bitcomes.com:8445', 'content-type': 'application/json', 'x-forwarded-for': '6.6.6.6' } }, '{"a":1}');
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { ok: true });
    assert.match(String(res.headers['set-cookie']), /relo=1/);
    assert.deepEqual(seen[0], { method: 'POST', url: '/api/v1/auth/login', host: 'taller.reloj.bitcomes.com:8445', origin: 'https://taller.reloj.bitcomes.com:8445', forwarded: '203.0.113.7', body: '{"a":1}' });
  } finally { f.server.close(); t.server.close(); }
});

test('si el certificado de la tablet no es el registrado, no se le manda nada', async () => {
  const seen = []; const t = await tablet(seen);
  const gateway = createGateway({ lookup: async () => ({ address: '127.0.0.1', port: t.port, fingerprint: 'a'.repeat(64) }) });
  const f = await front(gateway);
  try {
    const res = await call(f.port, { method: 'POST' }, 'secreto');
    assert.equal(res.status, 502);
    assert.match(res.body, /certificado/i);
    assert.equal(seen.length, 0);
  } finally { f.server.close(); t.server.close(); }
});

test('empresa desconocida o sin servidor registrado: avisa sin colgarse', async () => {
  const none = createGateway({ lookup: async () => null });
  const f = await front(none);
  try {
    const res = await call(f.port);
    assert.equal(res.status, 404);
    assert.match(res.body, /empresa/i);
  } finally { f.server.close(); }
});

test('tablet apagada: 503 con un mensaje claro', async () => {
  const gateway = createGateway({ lookup: async () => ({ address: '127.0.0.1', port: 1, fingerprint }) });
  const f = await front(gateway);
  try {
    const res = await call(f.port);
    assert.equal(res.status, 503);
    assert.match(res.body, /no est[aá] disponible/i);
  } finally { f.server.close(); }
});

test('una tablet que despierta tarde no da 503: la puerta reintenta', async () => {
  const spare = http.createServer(); await new Promise((r) => spare.listen(0, '127.0.0.1', r));
  const port = spare.address().port; await new Promise((r) => spare.close(r));
  const seen = []; let t;
  const wake = setTimeout(async () => {
    const server = https.createServer({ key, cert }, (req, res) => { seen.push(req.url); res.writeHead(200); res.end('listo'); });
    await new Promise((r) => server.listen(port, '127.0.0.1', r)); t = server;
  }, 900);
  const gateway = createGateway({ lookup: async () => ({ address: '127.0.0.1', port, fingerprint }) });
  const f = await front(gateway);
  try {
    const res = await call(f.port);
    assert.equal(res.status, 200);
    assert.equal(res.body, 'listo');
  } finally { clearTimeout(wake); f.server.close(); t?.close(); }
});

test('limita las peticiones por IP', async () => {
  const seen = []; const t = await tablet(seen);
  const gateway = createGateway({ lookup: async () => ({ address: '127.0.0.1', port: t.port, fingerprint }), maxPerMinute: 3 });
  const f = await front(gateway);
  try {
    const statuses = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await call(f.port)).status);
    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
  } finally { f.server.close(); t.server.close(); }
});
