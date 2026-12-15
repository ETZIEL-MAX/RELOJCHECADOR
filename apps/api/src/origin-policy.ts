/** Decide si la página que hace una petición con sesión puede hacerla. */
export type OriginPolicy = (req: { headers: { origin?: string | undefined; host?: string | undefined } }) => boolean;

/**
 * `sameHost` es para el servidor que corre en la tablet: su dirección cambia con el Wi-Fi, así que se acepta la página
 * que el propio servidor entregó (https://<host de la petición>). Otro sitio no puede imitarlo: el navegador no deja
 * que una página ajena fije el origen ni la cabecera Host.
 */
export function originPolicy(allowed: string[], sameHost: boolean): OriginPolicy {
  return ({ headers: { origin, host } }) => {
    if (!origin) return false;
    if (allowed.includes(origin)) return true;
    return sameHost && Boolean(host) && origin === `https://${host}`;
  };
}
