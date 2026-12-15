// TLS fijado por huella: los servidores de RELOchecador usan certificado propio, así que se confía solo en la huella
// que entregó el directorio, nunca en cualquier certificado.
import http from 'node:http';
import tls from 'node:tls';

const same = (a, b) => a.replaceAll(':', '').toLowerCase() === b.replaceAll(':', '').toLowerCase();

function pinnedSocket({ host, port, fingerprint }) {
  const socket = tls.connect({ host, port, rejectUnauthorized: false, servername: /^[\d.]+$/.test(host) ? undefined : host });
  socket.once('secureConnect', () => {
    if (!same(socket.getPeerCertificate().fingerprint256 ?? '', fingerprint)) {
      socket.destroy(new Error('La huella del certificado no coincide'));
    }
  });
  return socket;
}

/** Petición JSON a un servidor con huella fijada. Devuelve {status, body}. */
export function pinnedJson({ host, port, fingerprint, method = 'GET', path, headers = {}, json }) {
  return new Promise((resolve, reject) => {
    const body = json === undefined ? undefined : JSON.stringify(json);
    const request = http.request({
      method, path, host, port, headers: { ...headers, ...(body && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }) },
      createConnection: () => pinnedSocket({ host, port, fingerprint }),
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch { /* no era JSON */ }
        resolve({ status: response.statusCode ?? 0, body: parsed, text });
      });
    });
    request.setTimeout(15_000, () => request.destroy(new Error('Tiempo agotado')));
    request.on('error', reject);
    request.end(body);
  });
}

/**
 * Puerta local http://127.0.0.1 hacia el servidor con huella fijada. Así la ventana de RH abre sin avisos de
 * certificado y el navegador solo habla con este equipo.
 */
export function startPinnedProxy({ host, port, fingerprint, listenPort = 0 }) {
  const server = http.createServer((incoming, outgoing) => {
    const upstream = http.request({
      method: incoming.method, path: incoming.url, host, port, headers: incoming.headers,
      createConnection: () => pinnedSocket({ host, port, fingerprint }),
    }, (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    });
    upstream.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      outgoing.end('No se pudo llegar al servidor de la empresa.');
    });
    incoming.pipe(upstream);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}
