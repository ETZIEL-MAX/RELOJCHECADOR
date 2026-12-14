import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(here, '..');
const apiDir = resolve(webDir, '../api');
const apiPort = Number(process.env.E2E_API_PORT ?? 3100);
const webPort = Number(process.env.E2E_WEB_PORT ?? 5174);

async function waitForHttp(url, process, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (process.exitCode !== null || process.signalCode !== null) {
      throw new Error(`El servidor terminó antes de responder en ${url}`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timeout esperando ${url}`);
}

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

async function runSuite(mode) {
  const env = { ...process.env, E2E_BIOMETRICS: mode === 'biometrics' ? '1' : '0', E2E_MFA: mode === 'mfa' ? '1' : '0' };
  const api = spawn(process.execPath, ['--import', 'tsx', 'src/e2e-server.ts'], {
    cwd: apiDir,
    stdio: 'inherit',
    env: {
      ...env,
      PORT: String(apiPort),
      HOST: '127.0.0.1',
      CORS_ORIGIN: `http://localhost:${webPort},http://127.0.0.1:${webPort}`,
    },
  });
  const closed = new Promise((resolveClosed) => api.once('close', resolveClosed));
  try {
    await waitForHttp(`http://127.0.0.1:${apiPort}/health`, api);
    return await new Promise((resolveCode, reject) => {
      const pw = spawn(process.execPath, ['./node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)], {
        cwd: webDir,
        stdio: 'inherit',
        env: { ...env, PLAYWRIGHT_BASE_URL: `http://localhost:${webPort}` },
      });
      pw.once('error', reject);
      pw.once('close', (code) => resolveCode(code ?? 1));
    });
  } finally {
    api.kill();
    await closed;
  }
}

let exitCode = 0;
try {
  await waitForHttp(`http://127.0.0.1:${webPort}`, webProc);
  const modes = process.env.E2E_MFA === '1' ? ['mfa']
    : process.env.E2E_BIOMETRICS !== undefined ? [process.env.E2E_BIOMETRICS === '1' ? 'biometrics' : 'baseline']
    : ['baseline', 'biometrics', 'mfa'];
  for (const mode of modes) {
    const result = await runSuite(mode);
    if (result) exitCode = result;
  }
} finally {
  webProc.kill();
}

process.exit(exitCode);
