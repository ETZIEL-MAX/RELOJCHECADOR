// Llaves de WireGuard (Curve25519) generadas en este equipo: la privada nunca sale de aquí.
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';

const base64 = (b64url) => Buffer.from(b64url, 'base64url').toString('base64');

export function newKeys() {
  const { privateKey } = generateKeyPairSync('x25519');
  return { privateKey: base64(privateKey.export({ format: 'jwk' }).d), publicKey: publicFrom(privateKey) };
}

function publicFrom(privateKey) {
  return base64(createPublicKey(privateKey).export({ format: 'jwk' }).x);
}

/** Saca la llave pública de una privada guardada (base64 de 32 bytes). */
export function publicKeyOf(privateKeyBase64) {
  const d = Buffer.from(privateKeyBase64, 'base64');
  if (d.length !== 32) throw new Error('Llave privada inválida');
  const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), d]);
  return publicFrom(createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' }));
}
