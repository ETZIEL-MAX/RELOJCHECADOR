import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { newKeys, publicKeyOf } from '../lib/keys.mjs';
import { pinnedJson, startPinnedProxy } from '../lib/pinned.mjs';
import { clearState, loadState, saveState } from '../lib/state.mjs';
import { wgConf } from '../lib/wg-conf.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const cert = fixture('cert.pem');
const fingerprint = new X509Certificate(cert).fingerprint256.replaceAll(':', '').toLowerCase();

async function secureServer() {
  const server = createServer({ key: fixture('key.pem'), cert }, (req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ hola: 'mundo', host: req.headers.host, metodo: req.method }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
}

test('las llaves de WireGuard son de 32 bytes y la pública sale de la privada', () => {
  const a = newKeys();
  assert.equal(Buffer.from(a.privateKey, 'base64').length, 32);
  assert.equal(Buffer.from(a.publicKey, 'base64').length, 32);
  assert.equal(publicKeyOf(a.privateKey), a.publicKey);
  assert.notEqual(newKeys().privateKey, a.privateKey);
});

test('la configuración de WireGuard lleva la dirección del equipo y solo las rutas de su empresa', () => {
  const text = wgConf({ privateKey: 'PRIV=', tunnel: { address: '10.77.1.9', hubPublicKey: 'HUB=', endpoint: '3.18.181.56:51820', allowedIps: ['10.77.1.0/24'], keepalive: 25 } });
  assert.match(text, /Address = 10\.77\.1\.9\/32/);
  assert.match(text, /AllowedIPs = 10\.77\.1\.0\/24\n/);
  assert.match(text, /Endpoint = 3\.18\.181\.56:51820/);
  assert.match(text, /PersistentKeepalive = 25/);
});

test('la configuración rechaza datos que podrían meter líneas extra', () => {
  const tunnel = { address: '10.77.1.9', hubPublicKey: 'HUB=', endpoint: '1.2.3.4:51820', allowedIps: ['10.77.1.0/24'], keepalive: 25 };
  assert.throws(() => wgConf({ privateKey: 'P=', tunnel: { ...tunnel, endpoint: '1.2.3.4:1\nPostUp = calc' } }));
  assert.throws(() => wgConf({ privateKey: 'P=', tunnel: { ...tunnel, allowedIps: ['0.0.0.0/0\nPostUp = x'] } }));
});

test('con la huella correcta la petición pasa y con otra se rechaza', async () => {
  const { server, port } = await secureServer();
  try {
    const ok = await pinnedJson({ host: '127.0.0.1', port, fingerprint, path: '/x' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.hola, 'mundo');
    await assert.rejects(pinnedJson({ host: '127.0.0.1', port, fingerprint: 'ab'.repeat(32), path: '/x' }), /huella/i);
  } finally { server.close(); }
});

test('la puerta local reenvía al servidor sin cambiar el Host y responde 502 si la huella no es la esperada', async () => {
  const { server, port } = await secureServer();
  const good = await startPinnedProxy({ host: '127.0.0.1', port, fingerprint });
  const bad = await startPinnedProxy({ host: '127.0.0.1', port, fingerprint: 'cd'.repeat(32) });
  try {
    const answer = await fetch(`http://127.0.0.1:${good.port}/algo`).then((r) => r.json());
    assert.equal(answer.hola, 'mundo');
    assert.equal(answer.host, `127.0.0.1:${good.port}`);
    assert.equal((await fetch(`http://127.0.0.1:${bad.port}/algo`)).status, 502);
  } finally { server.close(); good.server.close(); bad.server.close(); }
});

test('el estado se guarda, se lee y se borra', () => {
  const dir = mkdtempSync(join(tmpdir(), 'relo-rh-'));
  assert.equal(loadState(dir), null);
  saveState(dir, { empresa: 'test' });
  assert.deepEqual(loadState(dir), { empresa: 'test' });
  clearState(dir);
  assert.equal(loadState(dir), null);
});
