import { request } from 'node:https';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { X509Certificate } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createSelfSigned } from './self-signed.js';

const now = new Date('2026-12-15T12:00:00Z');

describe('certificado propio de la tablet', () => {
  const made = createSelfSigned({ names: ['localhost', '127.0.0.1', '192.168.1.50'], days: 3650, now });
  const cert = new X509Certificate(made.cert);

  it('es un certificado válido, firmado por sí mismo', () => {
    expect(cert.verify(cert.publicKey)).toBe(true);
    expect(cert.subject).toContain('CN=RELOchecador');
    expect(cert.ca).toBe(false);
  });
  it('incluye los nombres y direcciones pedidos', () => {
    expect(cert.subjectAltName).toContain('DNS:localhost');
    expect(cert.subjectAltName).toContain('IP Address:127.0.0.1');
    expect(cert.subjectAltName).toContain('IP Address:192.168.1.50');
    expect(cert.checkHost('localhost')).toBe('localhost');
    expect(cert.checkIP('192.168.1.50')).toBe('192.168.1.50');
  });
  it('dura lo pedido', () => {
    expect(new Date(cert.validFrom).getTime()).toBeLessThanOrEqual(now.getTime());
    const days = (new Date(cert.validTo).getTime() - now.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(3640);
    expect(days).toBeLessThan(3660);
  });
  it('la huella es la SHA-256 del certificado, en minúsculas y sin separadores', () => {
    expect(made.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(made.fingerprint).toBe(cert.fingerprint256.replaceAll(':', '').toLowerCase());
  });
  it('dos generaciones dan certificados distintos', () => {
    expect(createSelfSigned({ names: ['localhost'], days: 1, now }).fingerprint).not.toBe(made.fingerprint);
  });
  it('un servidor https lo usa y un cliente que lo conoce se conecta', async () => {
    const server = createServer({ key: made.key, cert: made.cert }, (_req, res) => res.end('hola'));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const body = await new Promise<string>((resolve, reject) => {
      request({ host: '127.0.0.1', port, ca: made.cert, servername: 'localhost', checkServerIdentity: () => undefined }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve(text));
      }).on('error', reject).end();
    });
    server.close();
    expect(body).toBe('hola');
  });
});
