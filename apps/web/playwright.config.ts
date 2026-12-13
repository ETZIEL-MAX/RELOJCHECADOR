import { defineConfig, devices } from '@playwright/test';

const apiPort = 3100;
const webPort = 5174;
const externalUrl = process.env.PLAYWRIGHT_BASE_URL;
const chromiumChannel = process.env.PLAYWRIGHT_CHROMIUM_CHANNEL;

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: externalUrl ?? `http://localhost:${webPort}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], ...(chromiumChannel && { channel: chromiumChannel }) },
    },
  ],
  ...(externalUrl
    ? {}
    : {
        webServer: [
          {
            command: 'node ./node_modules/tsx/dist/cli.mjs src/e2e-server.ts',
            cwd: '../api',
            url: `http://127.0.0.1:${apiPort}/health`,
            reuseExistingServer: false,
            env: {
              ...process.env,
              PORT: String(apiPort),
              HOST: '127.0.0.1',
              CORS_ORIGIN: `http://localhost:${webPort},http://127.0.0.1:${webPort}`,
            },
          },
          {
            command: 'node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort',
            cwd: '.',
            url: `http://localhost:${webPort}`,
            reuseExistingServer: false,
            env: {
              ...process.env,
              VITE_PORT: String(webPort),
              VITE_API_ORIGIN: `http://127.0.0.1:${apiPort}`,
            },
          },
        ],
      }),
});
