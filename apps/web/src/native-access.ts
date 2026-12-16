import type { RedeemedAccess } from '@relochecador/shared';
import { api } from './api.js';
import { readStoredAccess } from './access-link.js';
import { stationDeviceKey } from './offline-punches.js';

/** Lo que la app Android recuerda de este equipo (la clave que le dio RH y un identificador propio). */
export interface NativeAccess { key: string; deviceId: string; kind: 'EMPLOYEE' | 'BRANCH' }

declare global {
  interface Window { ReloAndroid?: { access?: () => string } }
}

export function nativeAccess(): NativeAccess | null {
  try {
    const raw = window.ReloAndroid?.access?.();
    // Sin la app Android (iPhone o navegador): la clave que se escribió o abrió por enlace en /entrar.
    if (!raw) return readStoredAccess(localStorage);
    const value = JSON.parse(raw) as Partial<NativeAccess>;
    return value.key && value.deviceId && (value.kind === 'EMPLOYEE' || value.kind === 'BRANCH') ? value as NativeAccess : null;
  } catch {
    return null;
  }
}

/**
 * Pantalla única de un equipo que entró con la clave de RH: el teléfono de un empleado solo checa
 * y la tablet de sucursal solo muestra su checador. null: equipo normal (RH, supervisor o visitante).
 */
export function lockedScreen(): '/checador' | '/checar' | null {
  const access = nativeAccess();
  return !access ? null : access.kind === 'BRANCH' ? '/checar' : '/checador';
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
