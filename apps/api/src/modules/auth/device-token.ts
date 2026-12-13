import { createHash, randomBytes } from 'node:crypto';

export function generateDeviceToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashDeviceToken(token) };
}
export function hashDeviceToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
