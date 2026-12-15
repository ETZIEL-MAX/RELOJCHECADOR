#!/usr/bin/env node
// Servicio del directorio de RELOchecador (VPS). Sin dependencias: solo Node 18+.
//   node server.mjs                      -> arranca el servicio
//   node server.mjs crear <id> <nombre> <claveRH>   | listar | clave-rh <id> <nueva> | revocar <id> <equipo> | baja <id>
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createDirectory, DirError } from './core.mjs';

const DATA = process.env.RELO_DIR_DATA ?? '/var/lib/relo-directorio';
const CONF = process.env.RELO_DIR_CONF ?? '/etc/relo-directorio';
const PORT = Number(process.env.RELO_DIR_PORT ?? 8444);
// El 8445 es del portal público: la administración local va en el 8446 (solo 127.0.0.1).
const ADMIN_PORT = Number(process.env.RELO_DIR_ADMIN_PORT ?? 8446);
const IFACE = process.env.RELO_WG_IFACE ?? 'wg0';
const ENDPOINT = process.env.RELO_WG_ENDPOINT ?? '3.18.181.56:51820';
const CHAIN = 'RELO-WG';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryRun = (cmd, args) => { try { run(cmd, args); return true; } catch { return false; } };

// ---- Administración por línea de comandos (habla con el servicio por 127.0.0.1) ----
async function admin(path, body) {
  const response = await fetch(`http://127.0.0.1:${ADMIN_PORT}${path}`, body === undefined ? undefined
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) { console.error(`Error: ${data.error}`); process.exit(1); }
  return data;
}
const [command, ...args] = process.argv.slice(2);
if (command) {
  const usage = () => { console.error('Uso: crear <id> <nombre> <claveRH> | listar | clave-rh <id> <nueva> | revocar <id> <equipo> | baja <id>'); process.exit(2); };
  if (command === 'crear') { if (args.length < 3) usage(); console.log(await admin('/crear', { slug: args[0], name: args[1], rhKey: args[2] })); }
  else if (command === 'listar') console.log(JSON.stringify(await admin('/listar'), null, 2));
  else if (command === 'clave-rh') { if (args.length < 2) usage(); await admin('/clave-rh', { slug: args[0], rhKey: args[1] }); console.log('Clave de RH cambiada.'); }
  else if (command === 'revocar') { if (args.length < 2) usage(); await admin('/revocar', { slug: args[0], id: args[1] }); console.log('Equipo dado de baja.'); }
  else if (command === 'baja') { if (args.length < 1) usage(); await admin('/baja', { slug: args[0] }); console.log('Empresa dada de baja.'); }
  else usage();
  process.exit(0);
}

// ---- Estado en disco ----
mkdirSync(DATA, { recursive: true });
const dbFile = `${DATA}/directorio.json`;
const state = existsSync(dbFile) ? JSON.parse(readFileSync(dbFile, 'utf8')) : { companies: {} };
function save() { writeFileSync(`${dbFile}.tmp`, JSON.stringify(state, null, 1), { mode: 0o600 }); renameSync(`${dbFile}.tmp`, dbFile); }

// ---- WireGuard y aislamiento entre empresas ----
function ensureJump() {
  if (!tryRun('iptables', ['-C', 'DOCKER-USER', '-j', CHAIN])) run('iptables', ['-I', 'DOCKER-USER', '1', '-j', CHAIN]);
}
function resetChain() {
  tryRun('iptables', ['-N', CHAIN]);
  run('iptables', ['-F', CHAIN]);
  // Todo lo que entra o sale por la VPN y no sea servidor <-> equipos de la misma empresa se descarta.
  run('iptables', ['-A', CHAIN, '-i', IFACE, '-j', 'DROP']);
  run('iptables', ['-A', CHAIN, '-o', IFACE, '-j', 'DROP']);
  ensureJump();
}
function disallow(rule) { while (tryRun('iptables', ['-D', CHAIN, ...rule, '-j', 'ACCEPT'])); }
function allow(rule) { if (!tryRun('iptables', ['-C', CHAIN, ...rule, '-j', 'ACCEPT'])) run('iptables', ['-I', CHAIN, '1', ...rule, '-j', 'ACCEPT']); }
const net = {
  hubPublicKey: () => run('wg', ['show', IFACE, 'public-key']),
  addPeer: (publicKey, ip) => run('wg', ['set', IFACE, 'peer', publicKey, 'allowed-ips', `${ip}/32`]),
  removePeer: (publicKey) => run('wg', ['set', IFACE, 'peer', publicKey, 'remove']),
  dropCompany: (c) => {
    const base = `10.77.${c.n}`;
    disallow(['-i', IFACE, '-o', IFACE, '-s', `${base}.0/24`, '-d', `${base}.1/32`]);
    disallow(['-i', IFACE, '-o', IFACE, '-s', `${base}.1/32`, '-d', `${base}.0/24`]);
  },
  syncCompany: (c) => {
    const base = `10.77.${c.n}`;
    allow(['-i', IFACE, '-o', IFACE, '-s', `${base}.0/24`, '-d', `${base}.1/32`]);
    allow(['-i', IFACE, '-o', IFACE, '-s', `${base}.1/32`, '-d', `${base}.0/24`]);
  },
};
resetChain();
const directory = createDirectory({ state, net, save, endpoint: ENDPOINT });
directory.restore();
setInterval(() => { try { ensureJump(); } catch (error) { console.error('No se pudo revisar el firewall', error.message); } }, 60_000).unref();

// ---- Servicio público (HTTPS) ----
const failures = new Map();
const blocked = (ip) => (failures.get(ip)?.filter((t) => Date.now() - t < 600_000).length ?? 0) >= 10;
const failed = (ip) => failures.set(ip, [...(failures.get(ip) ?? []).filter((t) => Date.now() - t < 600_000), Date.now()]);

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (chunk) => { size += chunk.length; if (size > 262_144) { reject(new DirError(413, 'Solicitud demasiado grande.')); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new DirError(400, 'JSON no válido.')); } });
    req.on('error', reject);
  });
}
const bearer = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function route(req, res) {
  const ip = req.socket.remoteAddress ?? 'x';
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  if (req.method === 'GET' && pathname === '/health') return send(res, 200, { status: 'ok' });
  if (blocked(ip)) throw new DirError(429, 'Demasiados intentos. Espera unos minutos.');
  try {
    if (req.method === 'POST' && pathname === '/v1/enroll') return send(res, 200, directory.enroll(await readJson(req)));
    if (req.method === 'GET' && pathname === '/v1/config') return send(res, 200, directory.config(bearer(req)));
    if (req.method === 'PUT' && pathname === '/v1/servidor') { directory.setServer(bearer(req), await readJson(req)); return send(res, 200, { ok: true }); }
    if (req.method === 'PUT' && pathname === '/v1/claves') return send(res, 200, directory.syncKeys(bearer(req), (await readJson(req)).claves));
  } catch (error) {
    if (error instanceof DirError && (error.status === 401 || error.status === 409)) failed(ip);
    throw error;
  }
  throw new DirError(404, 'No existe.');
}
function handler(routeFn) {
  return async (req, res) => {
    try { await routeFn(req, res); } catch (error) {
      if (error instanceof DirError) return send(res, error.status, { error: error.message });
      console.error(error); send(res, 500, { error: 'Error interno.' });
    }
  };
}
https.createServer({ key: readFileSync(`${CONF}/key.pem`), cert: readFileSync(`${CONF}/cert.pem`) }, handler(route)).listen(PORT, '0.0.0.0', () => console.log(`Directorio en https://0.0.0.0:${PORT}`));

// ---- Administración local (solo 127.0.0.1) ----
http.createServer(handler(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  if (req.method === 'GET' && pathname === '/listar') return send(res, 200, directory.describe());
  if (req.method === 'GET' && pathname.startsWith('/empresa/')) return send(res, 200, directory.companyInfo(decodeURIComponent(pathname.slice(9))));
  const body = await readJson(req);
  if (pathname === '/crear') return send(res, 200, directory.createCompany(body));
  if (pathname === '/clave-rh') { directory.setRhKey(body.slug, body.rhKey); return send(res, 200, { ok: true }); }
  if (pathname === '/revocar') { directory.revoke(body.slug, body.id); return send(res, 200, { ok: true }); }
  if (pathname === '/baja') { directory.deleteCompany(body.slug); return send(res, 200, { ok: true }); }
  throw new DirError(404, 'No existe.');
})).listen(ADMIN_PORT, '127.0.0.1');
