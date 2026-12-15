import type { RedeemedAccess } from '@relochecador/shared';
import { api } from './api.js';
import { stationDeviceKey } from './offline-punches.js';

/** Lo que la app Android recuerda de este equipo (la clave que le dio RH y un identificador propio). */
export interface NativeAccess { key: string; deviceId: string; kind: 'EMPLOYEE' | 'BRANCH' }

declare global {
  interface Window { ReloAndroid?: { access?: () => string } }
}

export function nativeAccess(): NativeAccess | null {
  try {
    const raw = window.ReloAndroid?.access?.();
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<NativeAccess>;
    return value.key && value.deviceId && (value.kind === 'EMPLOYEE' || value.kind === 'BRANCH') ? value as NativeAccess : null;
  } catch {
    return null;
  }
}

/**
 * Vuelve a entrar con la clave recordada por la app: sesión de empleado o pase de la tablet de sucursal.
 * Así nadie tiene que iniciar sesión otra vez cuando vence la sesión o se borran los datos de la página.
 */
export async function recoverNativeAccess(kind: NativeAccess['kind']): Promise<RedeemedAccess | null> {
  const access = nativeAccess();
  if (!access || access.kind !== kind) return null;
  try {
    const result = await api.redeemAccessKey(access.key, access.deviceId);
    if (result.kind === 'BRANCH') localStorage.setItem(stationDeviceKey, result.deviceToken);
    return result;
  } catch {
    return null;
  }
}
