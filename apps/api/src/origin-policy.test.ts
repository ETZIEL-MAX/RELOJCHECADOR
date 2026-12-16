import { describe, expect, it } from 'vitest';
import { originPolicy } from './origin-policy.js';

const request = (origin: string | undefined, host = 'tablet.local:8443') => ({ headers: { origin, host } });

describe('política de origen de la sesión', () => {
  it('acepta solo los orígenes de la lista', () => {
    const allowed = originPolicy(['https://checador.bitcomes.com'], false);
    expect(allowed(request('https://checador.bitcomes.com'))).toBe(true);
    expect(allowed(request('https://otro.com'))).toBe(false);
    expect(allowed(request(undefined))).toBe(false);
  });
  it('con «mismo servidor» acepta la página servida por el propio equipo, sea cual sea su IP', () => {
    const allowed = originPolicy([], true);
    expect(allowed(request('https://192.168.1.50:8443', '192.168.1.50:8443'))).toBe(true);
    expect(allowed(request('https://10.0.0.7:8443', '10.0.0.7:8443'))).toBe(true);
  });
  it('con «mismo servidor» rechaza páginas de otro sitio aunque apunten a este equipo', () => {
    const allowed = originPolicy([], true);
    expect(allowed(request('https://sitio-malo.com', '192.168.1.50:8443'))).toBe(false);
    expect(allowed(request('http://192.168.1.50:8443', '192.168.1.50:8443'))).toBe(false);
    expect(allowed(request('https://192.168.1.50:9999', '192.168.1.50:8443'))).toBe(false);
    expect(allowed(request(undefined, '192.168.1.50:8443'))).toBe(false);
    expect(allowed({ headers: { origin: 'https://x' } })).toBe(false);
  });
});
