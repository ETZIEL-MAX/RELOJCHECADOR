// Archivo de configuración de WireGuard a partir de la respuesta del directorio.
export function wgConf({ privateKey, tunnel }) {
  const { address, hubPublicKey, endpoint, allowedIps, keepalive } = tunnel;
  for (const [name, value] of Object.entries({ address, hubPublicKey, endpoint })) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/=.:_-]+$/.test(value)) throw new Error(`Dato de túnel inválido: ${name}`);
  }
  const routes = allowedIps.map((route) => {
    if (!/^[0-9a-fA-F:.]+\/\d{1,3}$/.test(route)) throw new Error(`Ruta inválida: ${route}`);
    return route;
  });
  return [
    '[Interface]',
    `PrivateKey = ${privateKey}`,
    `Address = ${address}/32`,
    '',
    '[Peer]',
    `PublicKey = ${hubPublicKey}`,
    `Endpoint = ${endpoint}`,
    `AllowedIPs = ${routes.join(', ')}`,
    `PersistentKeepalive = ${Number(keepalive) || 25}`,
    '',
  ].join('\n');
}
