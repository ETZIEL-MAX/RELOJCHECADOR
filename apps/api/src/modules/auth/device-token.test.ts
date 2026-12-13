import { describe, expect, it } from 'vitest';
import { generateDeviceToken, hashDeviceToken } from './device-token.js';

describe('device-token', () => {
  it('genera un token aleatorio largo y su hash SHA-256 de 64 hex', () => {
    const a = generateDeviceToken();
    const b = generateDeviceToken();
    expect(a.token.length).toBeGreaterThanOrEqual(40);
    expect(a.token).not.toBe(b.token);
    expect(a.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDeviceToken(a.token)).toBe(a.tokenHash);
  });

  it('produce hashes distintos para tokens distintos', () => {
    expect(hashDeviceToken('token-uno')).not.toBe(hashDeviceToken('token-dos'));
  });
});
