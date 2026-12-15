import net from 'node:net';
import { isPrivateAddress, parseProxyHeader } from './proxy-protocol.mjs';

const realIps = new WeakMap();

/** IP de quien llamó: la del encabezado PROXY si Traefik lo mandó, o la del socket. */
export function clientIp(req) {
  const raw = req.socket._parent ?? req.socket;
  return realIps.get(raw) ?? req.socket.remoteAddress ?? 'x';
}

/**
 * Escucha en el puerto aceptando conexiones directas y las que reenvía Traefik con el protocolo PROXY.
 * Solo se cree el encabezado si la conexión viene de una dirección privada (Traefik en este servidor).
 */
export function listenWithProxy(server, port, host) {
  const front = net.createServer({ pauseOnConnect: true }, (socket) => {
    socket.on('error', () => socket.destroy());
    if (!isPrivateAddress(socket.remoteAddress)) return server.emit('connection', socket);
    let buffered = Buffer.alloc(0);
    const timer = setTimeout(() => socket.destroy(), 5_000);
    const onData = (chunk) => {
      buffered = Buffer.concat([buffered, chunk]);
      const parsed = parseProxyHeader(buffered);
      if (parsed.needMore) return;
      clearTimeout(timer);
      socket.off('data', onData);
      socket.pause();
      let rest = buffered;
      if (!parsed.none) { rest = buffered.subarray(parsed.length); if (parsed.ip) realIps.set(socket, parsed.ip); }
      if (rest.length) socket.unshift(rest);
      server.emit('connection', socket);
    };
    socket.on('data', onData);
    socket.resume();
  });
  return new Promise((resolve, reject) => {
    front.once('error', reject);
    server.address = () => front.address();
    server.close = ((close) => (cb) => { front.close(); return close.call(server, cb); })(server.close);
    front.listen(port, host, resolve);
  });
}
