#!/usr/bin/env node
// Servicio del portal de RELOchecador (VPS). Sin dependencias: solo Node 18+.
// Sirve la página pública y la cuenta del dueño; habla con el directorio solo por 127.0.0.1.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPortal, PortalError } from './core.mjs';
import { createSmtpMailer } from './smtp.mjs';
import { createGateway, slugFromHost } from './gateway.mjs';
import { clientIp, listenWithProxy } from './proxy-listener.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const env = process.env;
const PORT = Number(env.RELO_PORTAL_PORT ?? 8445);
const DATA = env.RELO_PORTAL_DATA ?? '/var/lib/relo-portal';
const CONF = env.RELO_PORTAL_CONF ?? '/etc/relo-portal';
const BASE_URL = (env.RELO_PORTAL_BASE_URL ?? 'https://reloj.bitcomes.com').replace(/\/$/, '');
const DOMAIN = (env.RELO_PORTAL_DOMAIN ?? 'reloj.bitcomes.com').toLowerCase();
const DIR_PORT = Number(env.RELO_DIR_ADMIN_PORT ?? 8446);
const PUBLIC = env.RELO_PORTAL_PUBLIC ?? join(HERE, 'public');

// ---- Directorio (solo local) ----
async function directory(method, path, body) {
  const response = await fetch(`http://127.0.0.1:${DIR_PORT}${path}`, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Error del directorio.'), { status: response.status });
  return data;
}
const dir = {
  crear: ({ slug, name, rhKey }) => directory('POST', '/crear', { slug, name, rhKey }),
  empresa: (slug) => directory('GET', `/empresa/${encodeURIComponent(slug)}`),
  claveRh: (slug, rhKey) => directory('POST', '/clave-rh', { slug, rhKey }),
  revocar: (slug, id) => directory('POST', '/revocar', { slug, id }),
  baja: (slug) => directory('POST', '/baja', { slug }),
};

// ---- Correo: Zoho por SMTP; sin credenciales el enlace queda en el registro del servicio ----
const smtpConfigured = Boolean(env.SMTP_USER && env.SMTP_PASS);
const mail = smtpConfigured
  ? createSmtpMailer({
    host: env.SMTP_HOST ?? 'smtp.zoho.com', port: Number(env.SMTP_PORT ?? 465), secure: env.SMTP_SECURE !== 'false',
    user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.SMTP_FROM ?? `RELO checador <${env.SMTP_USER}>`,
  })
  : { async send({ to, subject, text }) { console.log(`[correo sin SMTP configurado] Para: ${to}\nAsunto: ${subject}\n${text}\n`); } };

// ---- Estado ----
mkdirSync(DATA, { recursive: true });
const dbFile = join(DATA, 'portal.json');
const state = existsSync(dbFile) ? JSON.parse(readFileSync(dbFile, 'utf8')) : {};
function save() { writeFileSync(`${dbFile}.tmp`, JSON.stringify(state, null, 1), { mode: 0o600 }); renameSync(`${dbFile}.tmp`, dbFile); }
const portal = createPortal({ state, save, dir, mail, baseUrl: BASE_URL });

// ---- HTTP ----
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/cuenta': ['cuenta.html', 'text/html; charset=utf-8'],
  '/privacidad': ['privacidad.html', 'text/html; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/landing.js': ['landing.js', 'text/javascript; charset=utf-8'],
  '/cuenta.js': ['cuenta.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
};
const SECURITY = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'geolocation=(), camera=(), microphone=()',
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (chunk) => { size += chunk.length; if (size > 16_384) { reject(new PortalError(413, 'Solicitud demasiado grande.')); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new PortalError(400, 'JSON no válido.')); } });
    req.on('error', reject);
  });
}
const sessionOf = (req) => /(?:^|;\s*)relo_s=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
const cookie = (value, maxAge) => `relo_s=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
function send(res, status, body, extra = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY, ...extra });
  res.end(JSON.stringify(body));
}

async function api(req, res, pathname, ip) {
  // Cabecera propia: un sitio ajeno no puede mandarla sin permiso del navegador (CSRF).
  if (req.method === 'POST' && req.headers['x-relo'] !== '1') throw new PortalError(403, 'Solicitud no permitida.');
  const session = sessionOf(req);
  if (req.method === 'GET' && pathname === '/api/estado') return send(res, 200, { correo: smtpConfigured });
  if (req.method === 'GET' && pathname === '/api/yo') return send(res, 200, await portal.me(session));
  if (req.method !== 'POST') throw new PortalError(404, 'No existe.');
  const body = await readJson(req);
  switch (pathname) {
    case '/api/registro': return send(res, 200, await portal.register(body, ip));
    case '/api/verificar': return send(res, 200, await portal.verify(body.token, ip));
    case '/api/olvide': return send(res, 200, await portal.forgot(body, ip));
    case '/api/restablecer': return send(res, 200, await portal.reset(body, ip));
    case '/api/login': return send(res, 200, { ok: true }, { 'set-cookie': cookie(await portal.login(body, ip), 604800) });
    case '/api/logout': portal.logout(session); return send(res, 200, { ok: true }, { 'set-cookie': cookie('', 0) });
    case '/api/empresa': return send(res, 200, await portal.createCompany(session, body));
    case '/api/clave': return send(res, 200, await portal.regenerateKey(session));
    case '/api/revocar': return send(res, 200, await portal.revokeDevice(session, body.id));
    case '/api/baja': return send(res, 200, await portal.deregister(session, body));
    default: throw new PortalError(404, 'No existe.');
  }
}

async function route(req, res) {
  const ip = clientIp(req);
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  if (pathname.startsWith('/api/')) return api(req, res, pathname, ip);
  const file = STATIC[pathname];
  if (req.method === 'GET' && file) {
    res.writeHead(200, { 'content-type': file[1], 'cache-control': 'no-cache', ...SECURITY });
    return res.end(readFileSync(join(PUBLIC, file[0])));
  }
  throw new PortalError(404, 'No existe.');
}

// <empresa>.reloj.bitcomes.com reenvía al servidor de esa empresa (tablet o PC) por la VPN, fijando su certificado.
const servers = new Map();
const gateway = createGateway({
  lookup: async (slug) => {
    const cached = servers.get(slug);
    if (cached && Date.now() - cached.at < 30_000) return cached.target;
    const info = await dir.empresa(slug);
    const target = info.servidor ? { address: info.servidor.address, port: info.servidor.port, fingerprint: info.servidor.fingerprint } : null;
    servers.set(slug, { at: Date.now(), target });
    return target;
  },
});

const credentials = () => ({ key: readFileSync(join(CONF, 'key.pem')), cert: readFileSync(join(CONF, 'cert.pem')) });
const server = https.createServer(credentials(), async (req, res) => {
  const slug = slugFromHost(req.headers.host, DOMAIN);
  if (slug) return gateway.handle(req, res, slug, clientIp(req));
  try { await route(req, res); } catch (error) {
    if (error instanceof PortalError) return send(res, error.status, { error: error.message });
    console.error(error); send(res, 500, { error: 'Error interno.' });
  }
});
// Cuando certbot renueva el certificado, el servicio lo recarga sin reiniciarse.
setInterval(() => { try { server.setSecureContext(credentials()); } catch (error) { console.error('No se pudo recargar el certificado:', error.message); } }, 6 * 3600_000).unref();
listenWithProxy(server, PORT, '0.0.0.0').then(() => console.log(`Portal en ${BASE_URL} (correo: ${smtpConfigured ? 'SMTP' : 'solo registro'})`));
