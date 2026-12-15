// Puerta pública hacia el servidor de cada empresa (tablet o PC) por la VPN: https://<empresa>.<dominio>:8445
// Solo reenvía: no guarda nada. Fija la huella del certificado que la tablet registró en el directorio.
import http from 'node:http';
import tls from 'node:tls';

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'x-forwarded-for', 'x-forwarded-proto']);

/** Empresa a la que apunta el sitio visitado, o null si es el portal mismo u otro nombre. */
export function slugFromHost(host, baseDomain) {
  const name = String(host ?? '').toLowerCase().replace(/:\d+$/, '');
  const suffix = `.${baseDomain.toLowerCase()}`;
  if (!name.endsWith(suffix)) return null;
  const slug = name.slice(0, -suffix.length);
  return SLUG.test(slug) ? slug : null;
}

const page = (status, text) => ({ status, html: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RELO checador</title><body style="font:18px system-ui;max-width:32rem;margin:15vh auto;padding:0 1.2rem"><h1>RELO checador</h1><p>${text}</p></body>` });

/** Cada intento de conexión a la tablet, cuántos se hacen y la pausa entre ellos. */
const CONNECT_TIMEOUT_MS = 6_000;
const CONNECT_ATTEMPTS = 3;
const CONNECT_PAUSE_MS = 700;

/** @param {{lookup:(slug:string)=>Promise<{address:string,port:number,fingerprint:string}|null>, maxPerMinute?:number, timeoutMs?:number}} deps */
export function createGateway({ lookup, maxPerMinute = 600, timeoutMs = 30_000 }) {
  const hits = new Map();
  function limited(ip) {
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) for (const [key, list] of hits) if (!list.some((t) => now - t < 60_000)) hits.delete(key);
    return recent.length > maxPerMinute;
  }

  /** Una tablet dormida tarda en despertar: se reintenta unas veces antes de rendirse (la huella distinta no se reintenta). */
  async function connectPatiently(target) {
    let failure;
    for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt += 1) {
      try { return await connect(target); } catch (error) {
        if (error.code === 'PIN') throw error;
        failure = error;
        if (attempt < CONNECT_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, CONNECT_PAUSE_MS));
      }
    }
    throw failure;
  }

  /** Abre la conexión a la tablet y confirma que su certificado es el registrado antes de mandar nada. */
  function connect(target) {
    return new Promise((resolve, reject) => {
      const socket = tls.connect({ host: target.address, port: target.port, rejectUnauthorized: false, servername: '' });
      socket.setTimeout(CONNECT_TIMEOUT_MS, () => socket.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
      socket.once('error', reject);
      socket.once('secureConnect', () => {
        const seen = socket.getPeerCertificate()?.fingerprint256?.replaceAll(':', '').toLowerCase();
        if (seen !== target.fingerprint) {
          socket.destroy();
          return reject(Object.assign(new Error('huella distinta'), { code: 'PIN' }));
        }
        socket.setTimeout(0);
        socket.removeAllListeners('error');
        resolve(socket);
      });
    });
  }

  async function handle(req, res, slug, ip) {
    const reply = ({ status, html }) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(html); };
    if (limited(ip)) return reply(page(429, 'Demasiadas solicitudes. Espera un minuto e intenta de nuevo.'));
    const target = await lookup(slug).catch(() => null);
    if (!target) return reply(page(404, 'No encontramos esa empresa, o su servidor todavía no está registrado.'));
    let socket;
    try { socket = await connectPatiently(target); } catch (error) {
      if (error.code === 'PIN') return reply(page(502, 'El certificado del servidor de esta empresa no coincide con el registrado. Por seguridad no se conectó.'));
      return reply(page(503, 'El servidor de esta empresa no está disponible. Puede estar apagado o sin conexión; intenta más tarde.'));
    }
    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) if (!HOP.has(name)) headers[name] = value;
    headers['x-forwarded-for'] = ip;
    headers['x-forwarded-proto'] = 'https';
    const agent = new http.Agent({ keepAlive: false });
    agent.createConnection = () => socket;
    const upstream = http.request({ agent, host: target.address, port: target.port, method: req.method, path: req.url, headers }, (response) => {
      const out = {};
      for (const [name, value] of Object.entries(response.headers)) if (!HOP.has(name)) out[name] = value;
      res.writeHead(response.statusCode ?? 502, out);
      response.pipe(res);
    });
    upstream.setTimeout(timeoutMs, () => upstream.destroy(new Error('timeout')));
    upstream.on('error', () => { if (!res.headersSent) reply(page(503, 'El servidor de esta empresa no respondió. Intenta de nuevo.')); else res.destroy(); });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  }
  return { handle };
}
