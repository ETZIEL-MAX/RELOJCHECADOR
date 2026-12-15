import { createHash, randomInt } from 'node:crypto';

// Sin 0/O ni 1/I para que RH pueda dictarla o mandarla por mensaje sin confusiones.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Clave legible de 12 caracteres: XXXX-XXXX-XXXX. */
export function generateAccessKey(): string {
  const chars = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]!).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

export const normalizeAccessKey = (key: string) => key.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Misma huella que calcula el directorio del VPS (deploy/directorio/core.mjs), para validar la clave antes de la VPN. */
export function accessKeyHash(company: string, key: string): string {
  return createHash('sha256').update(`relo:${company.trim().toLowerCase()}:${normalizeAccessKey(key)}`).digest('hex');
}

/** PIN de 6 dígitos que RH da aparte del enlace. */
export const generatePin = (): string => String(randomInt(1_000_000)).padStart(6, '0');

/** Huella del PIN, atada a la clave y a la empresa (el PIN solo sirve con su propio enlace). */
export function pinHash(company: string, key: string, pin: string): string {
  return createHash('sha256').update(`relo-pin:${company.trim().toLowerCase()}:${normalizeAccessKey(key)}:${pin}`).digest('hex');
}
