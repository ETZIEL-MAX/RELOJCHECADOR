import http from 'node:http';
import tls from 'node:tls';

export interface DirectoryKey {
  id: string;
  hash: string;
  role: 'telefono' | 'tablet';
  label: string;
  branchId: string | null;
}

export interface DirectoryClient {
  publishServer(info: { fingerprint: string; port: number }): Promise<void>;
  publishKeys(keys: DirectoryKey[]): Promise<void>;
}

export interface DirectoryOptions {
  /** Por ejemplo https://3.18.181.56:8444 */
  url: string;
  /** SHA-256 (hex) del certificado del directorio: es lo único que se acepta. */
  fingerprint: string;
  /** Pase del servidor que entregó el directorio al registrarlo. */
  token: string;
}

const clean = (value: string) => value.replace(/:/g, '').toLowerCase();

/** Abre la conexión y comprueba la huella del certificado ANTES de mandar nada (el token no sale a un impostor). */
function pinnedSocket(url: URL, fingerprint: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: url.hostname, port: Number(url.port || 443), rejectUnauthorized: false, servername: '' });
    socket.setTimeout(15_000, () => socket.destroy(new Error('El directorio no respondió')));
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      if (clean(socket.getPeerCertificate().fingerprint256 ?? '') !== clean(fingerprint)) {
        socket.destroy();
        reject(new Error('El certificado del directorio no es el esperado'));
        return;
      }
      socket.removeListener('error', reject);
      resolve(socket);
    });
  });
}

export function createDirectoryClient({ url, fingerprint, token }: DirectoryOptions): DirectoryClient {
  const base = new URL(url);
  async function put(path: string, body: unknown): Promise<void> {
    const socket = await pinnedSocket(base, fingerprint);
    const payload = Buffer.from(JSON.stringify(body));
    await new Promise<void>((resolve, reject) => {
      const req = http.request({
        createConnection: () => socket, host: base.hostname, port: base.port, path, method: 'PUT',
        headers: { 'content-type': 'application/json', 'content-length': payload.length, authorization: `Bearer ${token}` },
      }, (res) => {
        res.resume();
        res.on('end', () => (res.statusCode && res.statusCode < 300 ? resolve() : reject(new Error(`El directorio respondió ${res.statusCode}`))));
      });
      req.on('error', reject);
      req.end(payload);
    });
  }
  return {
    publishServer: (info) => put('/v1/servidor', info),
    publishKeys: (keys) => put('/v1/claves', { claves: keys }),
  };
}
