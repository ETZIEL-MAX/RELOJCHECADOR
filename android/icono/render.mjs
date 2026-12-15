import http from 'node:http'; import { readFileSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module';
const require = createRequire('C:/Users/USUARIO/Documents/RELOchecador/apps/web/package.json');
const { chromium } = require('playwright');
const [, , input = 'face.html', output = 'icono.png'] = process.argv;
const dir = 'C:/Users/USUARIO/AppData/Local/Temp/claude/s/024739386004/scratchpad/icono/';
const server = http.createServer((req, res) => {
  if (req.url === '/three.module.js') { res.setHeader('content-type', 'text/javascript'); return res.end(readFileSync(dir + 'node_modules/three/build/three.module.js')); }
  res.setHeader('content-type', 'text/html'); res.end(readFileSync(dir + input));
}).listen(0);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
page.on('console', (m) => console.log('console:', m.text())); page.on('pageerror', (e) => console.log('error:', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.done === true', null, { timeout: 60000 });
writeFileSync(dir + output, await page.locator('canvas').screenshot());
await browser.close(); server.close(); console.log('listo');
