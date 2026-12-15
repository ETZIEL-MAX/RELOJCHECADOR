import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDirectoryClient } from './directory-client.js';
import { createSelfSigned } from './self-signed.js';

const received: { method?: string; url?: string; auth?: string; body?: string }[] = [];
let server: https.Server;
let url: string;
const cert = createSelfSigned({ names: ['127.0.0.1'], days: 30 });

beforeAll(async () => {
  server = https.createServer({ key: cert.key, cert: cert.cert }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: Buffer.concat(chunks).toString() });
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });

describe('cliente del directorio', () => {
  it('publica la huella del servidor con su pase', async () => {
    const client = createDirectoryClient({ url, fingerprint: cert.fingerprint, token: 'pase-123' });
    await client.publishServer({ fingerprint: 'a'.repeat(64), port: 8443 });
    expect(received.at(-1)).toMatchObject({ method: 'PUT', url: '/v1/servidor', auth: 'Bearer pase-123' });
    expect(JSON.parse(received.at(-1)!.body!)).toEqual({ fingerprint: 'a'.repeat(64), port: 8443 });
  });

  it('publica las claves vigentes', async () => {
    const client = createDirectoryClient({ url, fingerprint: cert.fingerprint.toUpperCase(), token: 'pase-123' });
    await client.publishKeys([{ id: 'k1', hash: 'b'.repeat(64), role: 'telefono', label: 'Ana', branchId: null }]);
    expect(JSON.parse(received.at(-1)!.body!).claves).toHaveLength(1);
  });

  it('no manda nada si el certificado no es el esperado', async () => {
    const before = received.length;
    const client = createDirectoryClient({ url, fingerprint: 'f'.repeat(64), token: 'pase-123' });
    await expect(client.publishServer({ fingerprint: 'a'.repeat(64), port: 8443 })).rejects.toThrow(/certificado/);
    expect(received.length).toBe(before);
  });

  it('falla si el directorio responde con error', async () => {
    server.removeAllListeners('request');
    server.on('request', (_req, res) => { res.writeHead(401).end('{}'); });
    const client = createDirectoryClient({ url, fingerprint: cert.fingerprint, token: 'malo' });
    await expect(client.publishKeys([])).rejects.toThrow(/401/);
  });
});
