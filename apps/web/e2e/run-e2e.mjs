import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(here, '..');
const apiDir = resolve(webDir, '../api');
const apiPort = 3100;
const webPort = 5174;

async function waitForHttp(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timeout esperando ${url}`);
}

const apiProc = spawn(
  process.execPath,
  ['./node_modules/tsx/dist/cli.mjs', 'src/e2e-server.ts'],
  {
    cwd: apiDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(apiPort),
      HOST: '127.0.0.1',
      CORS_ORIGIN: `http://localhost:${webPort},http://127.0.0.1:${webPort}`,
    },
  },
);

const webProc = spawn(
  process.execPath,
  ['./node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
  {
    cwd: webDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_PORT: String(webPort),
      VITE_API_ORIGIN: `http://127.0.0.1:${apiPort}`,
    },
  },
);

let exitCode;
try {
  await Promise.all([
    waitForHttp(`http://127.0.0.1:${apiPort}/health`),
    waitForHttp(`http://127.0.0.1:${webPort}`),
  ]);

  exitCode = await new Promise((resolveCode) => {
    const pw = spawn(
      process.execPath,
      ['./node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)],
      {
        cwd: webDir,
        stdio: 'inherit',
        env: {
          ...process.env,
          PLAYWRIGHT_BASE_URL: `http://localhost:${webPort}`,
        },
      },
    );
    pw.on('close', (code) => resolveCode(code ?? 1));
  });
} finally {
  apiProc.kill();
  webProc.kill();
}

process.exit(exitCode);
