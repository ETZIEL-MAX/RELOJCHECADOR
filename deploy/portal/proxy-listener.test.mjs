import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { test } from 'node:test';
import { clientIp, listenWithProxy } from './proxy-listener.mjs';

const fixtures = new URL('../../windows/test/fixtures/', import.meta.url);
const options = { key: readFileSync(new URL('key.pem', fixtures)), cert: readFileSync(new URL('cert.pem', fixtures)) };
const SIG = Buffer.from('0d0a0d0a000d0a515549540a', 'hex');
const header = (ip) => Buffer.concat([SIG, Buffer.from([0x21, 0x11, 0, 12]), Buffer.from(ip), Buffer.from([10, 0, 0, 1, 0xc8, 0x01, 0x01, 0xbb])]);

async function start() {
  const server = https.createServer(options, (req, res) => res.end(clientIp(req)));
  await listenWithProxy(server, 0, '127.0.0.1');
  return { server, port: server.address().port };
}
const get = (port, prefix) => new Promise((resolve, reject) => {
  const raw = net.connect(port, '127.0.0.1', () => {
    if (prefix) raw.write(prefix);
    const secure = tls.connect({ socket: raw, rejectUnauthorized: false, servername: 'x' }, () => secure.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
    let data = ''; secure.on('data', (c) => { data += c; }); secure.on('end', () => resolve(data.split('\r\n\r\n')[1])); secure.on('error', reject);
  });
  raw.on('error', reject);
});

test('con encabezado PROXY desde una dirección privada, la IP real es la que viene en él', async () => {
  const { server, port } = await start();
  try { assert.equal(await get(port, header([203, 0, 113, 9])), '203.0.113.9'); } finally { server.close(); }
});

test('sin encabezado (conexión directa) funciona igual y usa la dirección del socket', async () => {
  const { server, port } = await start();
  try { assert.equal(await get(port), '127.0.0.1'); } finally { server.close(); }
});
