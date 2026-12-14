import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const api = fileURLToPath(new URL('../apps/api/', import.meta.url));
const web = fileURLToPath(new URL('../apps/web/', import.meta.url));
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Ejecuta pnpm dev:pruebas desde el repositorio');

const password = 'Prueba-Local-5177';
const wifiAddress = Object.values(networkInterfaces()).flat().find((item) =>
  item?.family === 'IPv4' && !item.internal && item.address.startsWith('192.168.'))?.address;
const env = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: 'file:./data/pruebas-sin-verificacion.sqlite',
  SEED_DEMO: 'true',
  SEED_COMPANY_NAME: 'Empresa de pruebas',
  SEED_ADMIN_EMAIL: 'pruebas@demo.test',
  SEED_ADMIN_PASSWORD: password,
  VITE_API_ORIGIN: 'http://127.0.0.1:3003',
  VITE_STATION_DEMO: '1',
  VITE_STATION_DEMO_PASSWORD: password,
  TEST_WIFI_ORIGIN: wifiAddress ? `http://${wifiAddress}:5177` : '',
  TEST_HTTPS_ORIGIN: wifiAddress ? `https://${wifiAddress}:5444` : '',
};

function setup(args) {
  const isScript = /\.[cm]?js$/i.test(pnpm);
  const child = spawn(isScript ? process.execPath : pnpm, isScript ? [pnpm, ...args] : args, {
    cwd: root, env, stdio: 'inherit',
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`No se pudo ejecutar pnpm ${args.join(' ')}`));
    });
  });
}

const dataDirectory = join(api, 'data');
const database = join(dataDirectory, 'pruebas-sin-verificacion.sqlite');
mkdirSync(dataDirectory, { recursive: true });
if (!existsSync(database)) new DatabaseSync(database).close();

await setup(['--filter', './packages/*', 'run', 'build']);
await setup(['db:deploy']);
await setup(['db:generate']);
await setup(['db:seed']);

const processes = [];
const stop = () => processes.forEach((child) => { if (child.exitCode === null) child.kill(); });
function launch(cwd, args) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });
  processes.push(child);
  child.once('error', (error) => {
    console.error(error.message);
    process.exitCode = 1;
    stop();
  });
  child.once('exit', (code) => {
    if (code) process.exitCode = code;
    stop();
  });
  return child;
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const backend = launch(api, ['--import', 'tsx', 'src/test-station-server.ts']);
const deadline = Date.now() + 30_000;
let ready = false;
while (backend.exitCode === null && backend.signalCode === null && Date.now() < deadline) {
  ready = await fetch('http://127.0.0.1:3003/ready', { signal: AbortSignal.timeout(500) })
    .then((res) => res.ok, () => false);
  if (ready) break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}
if (!ready) {
  stop();
  throw new Error('La API de pruebas no arrancó');
}
launch(web, ['./node_modules/vite/bin/vite.js', '--host', '0.0.0.0', '--port', '5177', '--strictPort']);
if (wifiAddress) console.log(`Celular en la misma red: http://${wifiAddress}:5177/checar`);
