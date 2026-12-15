#!/usr/bin/env node
/**
 * RELOchecador para RH en Windows.
 *
 *   node windows/relo-rh.mjs con-servidor [--empresa test] [--clave 1234]
 *       Se conecta por VPN al servidor de la empresa (la tablet) y abre el panel en una ventana.
 *   node windows/relo-rh.mjs sin-servidor
 *       Corre el servidor en este mismo equipo (SQLite local) y abre el panel; no necesita tablet ni internet.
 *   node windows/relo-rh.mjs olvidar
 *       Borra lo que este equipo recuerda de la empresa.
 *
 * Opciones: --sin-ventana (no abre Edge, solo deja corriendo), --puerto 8450.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { newKeys, publicKeyOf } from './lib/keys.mjs';
import { pinnedJson, startPinnedProxy } from './lib/pinned.mjs';
import { clearState, loadState, saveState } from './lib/state.mjs';
import { wgConf } from './lib/wg-conf.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIRECTORY = process.env.RELO_DIRECTORY_URL ?? 'https://3.18.181.56:8444';
const DIRECTORY_FINGERPRINT = process.env.RELO_DIRECTORY_FINGERPRINT ?? '375a1dd8c6f81d4e8f2ed377d6cd9928b62013eb56337b5796ef8fa3078e20e4';
const home = process.env.RELO_RH_HOME ?? join(process.env.LOCALAPPDATA ?? join(process.env.HOME ?? '.', '.local/share'), 'RELOchecador-RH');
const TUNNEL = 'relo-rh';

const args = process.argv.slice(2);
const mode = args.find((a) => !a.startsWith('--')) ?? 'ayuda';
const option = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(`--${name}`);
const say = (text) => console.log(text);
const fail = (text) => { console.error(`\n${text}\n`); process.exit(1); };

const directory = new URL(DIRECTORY);
const ask = (request) => pinnedJson({ host: directory.hostname, port: Number(directory.port) || 443, fingerprint: DIRECTORY_FINGERPRINT, ...request });

async function prompt(question, fallback) {
  if (fallback) return fallback;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim(); } finally { rl.close(); }
}

// ---------- Con servidor: directorio + VPN ----------

async function registerWithDirectory() {
  const empresa = await prompt('Empresa: ', option('empresa'));
  const clave = await prompt('Clave de RH: ', option('clave'));
  if (!empresa || !clave) fail('Escribe la empresa y la clave de RH.');
  const keys = newKeys();
  const answer = await ask({ method: 'POST', path: '/v1/enroll', json: { empresa, clave, publicKey: keys.publicKey, nombre: hostname(), rol: 'rh' } }).catch((e) => fail(`No se pudo hablar con el directorio: ${e.message}`));
  if (answer.status !== 200 || !answer.body) fail(answer.body?.message ?? answer.body?.error ?? `El directorio respondió ${answer.status}.`);
  return { empresa, privateKey: keys.privateKey, deviceToken: answer.body.deviceToken, ...pick(answer.body) };
}

const pick = (b) => ({ nombreEmpresa: b.nombreEmpresa, rol: b.rol, tunel: b.tunel, servidor: b.servidor });

async function refreshConfig(state) {
  const answer = await ask({ path: '/v1/config', headers: { authorization: `Bearer ${state.deviceToken}` } }).catch(() => null);
  if (!answer) { say('Sin conexión con el directorio: se usan los datos guardados.'); return state; }
  if (answer.status === 401) { clearState(home); fail('Este equipo ya no tiene acceso a la empresa. Vuelve a abrir y escribe la clave de RH.'); }
  return answer.status === 200 && answer.body ? { ...state, ...pick(answer.body) } : state;
}

function wireguardExe() {
  return ['C:/Program Files/WireGuard/wireguard.exe', 'C:/Program Files (x86)/WireGuard/wireguard.exe'].find(existsSync);
}

function tunnelRunning() {
  const result = spawnSync('sc.exe', ['query', `WireGuardTunnel$${TUNNEL}`], { encoding: 'utf8' });
  return /RUNNING/.test(result.stdout ?? '');
}

function ensureTunnel(state) {
  mkdirSync(home, { recursive: true });
  const conf = join(home, `${TUNNEL}.conf`);
  writeFileSync(conf, wgConf({ privateKey: state.privateKey, tunnel: state.tunel }), { mode: 0o600 });
  if (process.platform !== 'win32') { say(`Configuración de WireGuard en ${conf} (actívala con wg-quick).`); return; }
  if (tunnelRunning()) { say('La conexión segura ya está encendida.'); return; }
  const exe = wireguardExe();
  if (!exe) {
    fail(`Falta instalar WireGuard para Windows (gratis, oficial):\n  winget install WireGuard.WireGuard\nDespués vuelve a abrir esto.\n(Si prefieres, importa a mano el archivo ${conf} en la app de WireGuard.)`);
  }
  say('Encendiendo la conexión segura (Windows pedirá permiso de administrador una vez)…');
  const run = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Start-Process -FilePath '${exe}' -ArgumentList '/installtunnelservice','${conf}' -Verb RunAs -Wait`], { encoding: 'utf8' });
  if (run.status !== 0) fail('No se pudo encender la conexión segura. ¿Aceptaste el permiso de administrador?');
}

async function reachable(host, port, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const ok = await new Promise((done) => {
      const socket = new net.Socket();
      socket.setTimeout(2000);
      socket.once('connect', () => { socket.destroy(); done(true); });
      socket.once('error', () => done(false));
      socket.once('timeout', () => { socket.destroy(); done(false); });
      socket.connect(port, host);
    });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}
async function withServer() {
  let state = loadState(home);
  if (!state || state.modo !== 'con-servidor') state = { modo: 'con-servidor', ...(await registerWithDirectory()) };
  else state = await refreshConfig(state);
  state.modo = 'con-servidor';
  saveState(home, state);
  if (!state.servidor) fail('La tablet de la empresa todavía no está en línea. Enciéndela y vuelve a intentar.');
  ensureTunnel(state);
  say(`Buscando el servidor de ${state.nombreEmpresa} (${state.servidor.address})…`);
  if (!(await reachable(state.servidor.address, state.servidor.port))) fail('No se alcanza el servidor de la empresa. Revisa que la tablet esté encendida y con internet.');
  return { host: state.servidor.address, port: state.servidor.port, fingerprint: state.servidor.fingerprint, label: state.nombreEmpresa, stop: () => {} };
}

// ---------- Sin servidor: servidor local ----------

async function withoutServer() {
  const dir = join(home, 'local');
  mkdirSync(join(dir, 'data'), { recursive: true });
  const secretsFile = join(dir, 'secretos.json');
  let secrets;
  try { secrets = JSON.parse(readFileSync(secretsFile, 'utf8')); } catch {
    secrets = { jwt: randomBytes(36).toString('base64url'), biometric: randomBytes(32).toString('base64url'), admin: randomBytes(14).toString('base64url') };
    writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  }
  const entry = join(root, 'apps/api/dist/android-server.js');
  const web = join(root, 'apps/web/dist');
  if (!existsSync(entry) || !existsSync(join(web, 'index.html'))) fail('Falta compilar el proyecto: ejecuta "pnpm install" y "pnpm build" en la carpeta del proyecto.');
  const port = Number(option('puerto-servidor') ?? 8443);
  const child = spawn(process.execPath, [entry], {
    cwd: join(root, 'apps/api'), stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), LOG_LEVEL: 'warn',
      DATABASE_URL: pathToFileURL(join(dir, 'data', 'relo.sqlite')).href,
      JWT_SECRET: secrets.jwt, BIOMETRIC_KEY: secrets.biometric,
      SEED_COMPANY_NAME: process.env.RELO_EMPRESA ?? 'Mi empresa', SEED_ADMIN_EMAIL: 'admin@empresa.mx', SEED_ADMIN_PASSWORD: secrets.admin,
      WEB_DIR: web, ALLOW_SAME_HOST_ORIGIN: 'true',
    },
  });
  child.stderr.on('data', (d) => process.stderr.write(d));
  child.stdout.on('data', (d) => process.stdout.write(d));
  child.on('exit', (code) => { if (!stopping) fail(`El servidor local se detuvo (código ${code}).`); });
  const fingerprintFile = join(dir, 'data', 'tls', 'fingerprint.txt');
  for (let i = 0; i < 60 && !existsSync(fingerprintFile); i++) await new Promise((r) => setTimeout(r, 500));
  if (!existsSync(fingerprintFile)) fail('El servidor local no arrancó.');
  if (!(await reachable('127.0.0.1', port, 30))) fail('El servidor local no respondió.');
  say(`\nPanel local — usuario: admin@empresa.mx   contraseña: ${secrets.admin}`);
  return { host: '127.0.0.1', port, fingerprint: readFileSync(fingerprintFile, 'utf8').trim(), label: 'este equipo', stop: () => child.kill() };
}

// ---------- Ventana ----------

let stopping = false;

function edge() {
  return ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
}

async function main() {
  if (mode === 'olvidar') { clearState(home); say('Listo: este equipo olvidó la empresa.'); return; }
  if (mode !== 'con-servidor' && mode !== 'sin-servidor') {
    say('Uso:\n  node windows/relo-rh.mjs con-servidor [--empresa test --clave 1234]\n  node windows/relo-rh.mjs sin-servidor\n  node windows/relo-rh.mjs olvidar');
    return;
  }
  const target = mode === 'con-servidor' ? await withServer() : await withoutServer();
  const proxy = await startPinnedProxy({ host: target.host, port: target.port, fingerprint: target.fingerprint, listenPort: Number(option('puerto') ?? 0) });
  const url = `http://127.0.0.1:${proxy.port}/`;
  say(`RELOchecador de ${target.label} en ${url}`);
  const shutdown = () => { stopping = true; target.stop(); proxy.server.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  const browser = has('sin-ventana') ? null : edge();
  if (!browser) {
    if (!has('sin-ventana')) say('No encontré Edge ni Chrome: abre esa dirección en tu navegador.');
    say('Ctrl+C para cerrar.');
    return;
  }
  const window = spawn(browser, [`--app=${url}`, `--user-data-dir=${join(home, 'ventana')}`, '--no-first-run'], { stdio: 'ignore' });
  window.on('exit', shutdown);
}

main().catch((e) => fail(e.message));
