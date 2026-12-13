import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const webDir = resolve(repoRoot, 'apps/web');
const { chromium } = createRequire(resolve(webDir, 'package.json'))('@playwright/test');
const apiDir = resolve(repoRoot, 'apps/api');
const outDir = resolve(here, '../public/screens');
mkdirSync(outDir, { recursive: true });

const apiPort = 3106;
const webPort = 5176;

const streetTileSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect width="256" height="256" fill="#e8efe2"/>
  <rect x="18" y="18" width="88" height="76" rx="6" fill="#dce6d3"/>
  <rect x="132" y="18" width="106" height="76" rx="6" fill="#d3e3c8"/>
  <rect x="18" y="118" width="88" height="118" rx="6" fill="#dfe8d7"/>
  <rect x="132" y="118" width="106" height="118" rx="6" fill="#dce6d3"/>
  <path d="M0 106 H256 M118 0 V256" stroke="#ffffff" stroke-width="14"/>
  <path d="M0 180 H256 M190 0 V256" stroke="#f7f9f4" stroke-width="7"/>
  <path d="M0 106 H256 M118 0 V256" stroke="#cbd6c2" stroke-width="1" stroke-dasharray="6 6"/>
</svg>`;

async function waitForHttp(url, proc, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`Proceso terminó antes de ${url}`);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timeout esperando ${url}`);
}

const api = spawn(process.execPath, ['--import', 'tsx', 'src/e2e-server.ts'], {
  cwd: apiDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    E2E_BIOMETRICS: '1',
    E2E_MFA: '0',
    PORT: String(apiPort),
    HOST: '127.0.0.1',
    CORS_ORIGIN: `http://127.0.0.1:${webPort},http://localhost:${webPort}`,
  },
});

const web = spawn(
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

const base = `http://127.0.0.1:${webPort}`;
const shot = async (page, name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(outDir, name), type: 'png' });
  console.log(`Capturada: ${name}`);
};

try {
  await waitForHttp(`http://127.0.0.1:${apiPort}/health`, api);
  await waitForHttp(base, web);

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    permissions: ['geolocation'],
    geolocation: { latitude: 19.43262, longitude: -99.13321, accuracy: 12 },
  });

  await context.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: streetTileSvg }),
  );

  // Cámara sintética con retrato estilizado sobre el lienzo para que se vea realista y pase el analizador E2E
  await context.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext('2d');
        let red = 125;
        let green = 55;
        window.addEventListener('camera-pose', (event) => {
          [red, green] = event.detail;
        });
        const paint = () => {
          // El pixel (0,0) controla la postura sintética en e2e-server.ts
          ctx.fillStyle = `rgb(${red}, ${green}, 82)`;
          ctx.fillRect(0, 0, 320, 240);
          // Silueta amigable en el centro para las capturas visuales
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.beginPath();
          ctx.arc(160, 95, 44, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(160, 205, 76, 55, 0, Math.PI, 0, false);
          ctx.fill();
          ctx.strokeStyle = '#4ce09b';
          ctx.lineWidth = 3;
          ctx.strokeRect(95, 36, 130, 145);
        };
        paint();
        const stream = canvas.captureStream(30);
        const timer = window.setInterval(() => {
          if (stream.getVideoTracks()[0]?.readyState === 'live') paint();
          else window.clearInterval(timer);
        }, 25);
        return stream;
      },
    });
  });

  const page = await context.newPage();

  const pose = async (red, green = 55) => {
    const btn = page.getByRole('button', { name: 'Capturar foto' });
    await btn.waitFor({ state: 'visible' });
    await page.evaluate(async ([r, g]) => {
      const video = document.querySelector('video');
      const frame = new Promise((res) => video.requestVideoFrameCallback(() => res()));
      window.dispatchEvent(new CustomEvent('camera-pose', { detail: [r, g] }));
      await frame;
    }, [red, green]);
    await btn.click();
  };

  // 1. Pantalla de inicio
  await page.goto(base);
  await shot(page, '01-inicio.png');

  // Login RH
  await page.goto(`${base}/login`);
  await page.getByLabel('Correo').fill('rh@demo.mx');
  await page.getByLabel('Contraseña').fill('Admin#2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('heading', { name: 'Panel de asistencia' }).waitFor();

  // 2. Configuración de empresa y opciones de campo
  await page.getByRole('button', { name: 'Configuración' }).click();
  await page.getByRole('button', { name: 'Empleados', exact: true }).click();
  await page.getByLabel('Razón social').fill('Comercializadora Ruta Sur S.A. de C.V.');
  await page.getByLabel('RFC (opcional)').fill('CRS210415AB9');
  await page.getByLabel('Estado (ISN)').fill('Ciudad de México');
  await page.getByRole('button', { name: 'Guardar datos de empresa' }).click();
  await page.getByText('Datos de la empresa guardados.').waitFor();
  await page.getByLabel('Visitas a clientes (vendedores)').check();
  await page.getByLabel('Cola sin conexión (Offline PWA)').check();
  await page.getByRole('button', { name: 'Guardar opciones' }).click();
  await page.getByText('Opciones de campo guardadas.').waitFor();
  await shot(page, '02-empresa-opciones.png');

  // 3. Sucursal con mapa de geocerca y clientes
  await page.getByRole('button', { name: 'Sucursales', exact: true }).click();
  await page.getByRole('button', { name: 'Editar sucursal' }).first().click();
  await page.getByRole('button', { name: 'Elegir ubicación en el mapa' }).click();
  await page.getByLabel('Mapa de la geocerca').waitFor();
  await page.getByLabel('Mapa de la geocerca').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  await shot(page, '03-sucursal-geocerca.png');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Nuevo cliente' }).click();
  await page.getByLabel('Nombre del cliente').fill('Distribuidora Centro Histórico');
  await page.getByLabel('Latitud (opcional)').fill('19.4327');
  await page.getByLabel('Longitud (opcional)').fill('-99.13325');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByText('Cliente registrado.').waitFor();

  // 4. Empleados y registro facial LFPDPPP
  await page.getByRole('button', { name: 'Empleados', exact: true }).click();
  const anaRow = page.getByRole('row').filter({ hasText: 'Ana' });
  await anaRow.getByRole('button', { name: 'Registro facial' }).click();
  await page.getByLabel('Versión del aviso de privacidad').fill('LFPDPPP-2026.1');
  await page.getByRole('checkbox', { name: /autorizó la captura/ }).check();
  await page.getByRole('button', { name: 'Iniciar captura facial' }).click();
  await page.getByRole('button', { name: 'Capturar foto' }).waitFor();
  await shot(page, '04-empleados-rostro.png');
  await pose(125);
  await pose(20);
  await pose(235);
  await page.getByText('Rostro registrado.').waitFor();
  await page.getByRole('button', { name: 'Cerrar registro facial' }).click();

  // 5. Tablets fijas y de ruta
  await page.getByRole('button', { name: 'Tablets', exact: true }).click();
  await page.getByLabel('Nombre').fill('Tablet Ruta Ventas 01');
  await page.getByLabel('Modalidad').selectOption('MOBILE');
  await page.getByRole('button', { name: 'Registrar tablet' }).click();
  await page.getByRole('button', { name: 'Ocultar token' }).click();
  await page.getByLabel('Nombre').fill('Kiosco Recepción Matriz');
  await page.getByLabel('Modalidad').selectOption('FIXED');
  await page.getByRole('combobox', { name: /Sucursal/ }).selectOption({ label: 'Matriz' });
  await page.getByRole('button', { name: 'Registrar tablet' }).click();
  const deviceToken = await page.getByLabel('Copia el token para vincular la tablet').inputValue();
  await shot(page, '05-tablets-dispositivos.png');
  await page.getByRole('button', { name: 'Salir' }).click();

  // 6. Checador celular Ana: reto facial + checada aprobada + historial + LFPDPPP
  await page.goto(`${base}/login?destino=checador`);
  await page.getByLabel('Correo').fill('ana@demo.mx');
  await page.getByLabel('Contraseña').fill('Admin#2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Checar con cámara y GPS' }).click();
  await page.getByText('Mira de frente', { exact: true }).waitFor();
  await shot(page, '06a-reto-camara.png');
  await pose(125);
  const turnText = await page.getByText(/Gira el rostro hacia tu (izquierda|derecha)/).textContent();
  await pose(turnText?.includes('izquierda') ? 20 : 235);
  await page.getByText('Vuelve a mirar de frente').waitFor();
  await pose(125);
  await page.getByRole('status').waitFor();
  await page.getByText('Aviso de privacidad y protección de datos', { exact: true }).click();
  await page.getByRole('button', { name: 'Aceptar aviso de privacidad (LFPDPPP)' }).click();
  await page.getByText(/Consentimiento expreso registrado/).waitFor();
  await shot(page, '06b-checador-aprobada.png');

  // Checada adicional en REVIEW (con GPS sospechoso accuracy=0 sin salto imposible) para mostrar evidencia cifrada y ruta
  await context.setGeolocation({ latitude: 19.43268, longitude: -99.13325, accuracy: 0 });
  await page.locator('summary').filter({ hasText: 'Comida' }).click();
  await page.getByRole('button', { name: 'Inicio de visita' }).click();
  await page.getByLabel('Cliente (opcional)').selectOption({ label: 'Distribuidora Centro Histórico' });
  await page.getByLabel('Nota de visita (opcional)').fill('Entrega de pedido semanal');
  await page.getByRole('button', { name: 'Checar con cámara y GPS' }).click();
  await pose(125);
  const turnText2 = await page.getByText(/Gira el rostro hacia tu (izquierda|derecha)/).textContent();
  await pose(turnText2?.includes('izquierda') ? 20 : 235);
  await pose(125);
  await page.getByRole('status').waitFor();
  await context.setGeolocation({ latitude: 19.43265, longitude: -99.13318, accuracy: 10 });

  // 7. Modo Tablet 1:N manos libres (sin escribir número de empleado)
  await page.getByRole('button', { name: 'Tablet de sucursal' }).click();
  await page.getByLabel('Token de la tablet').fill(deviceToken);
  await page.getByRole('button', { name: 'Vincular tablet' }).click();
  await page.locator('summary').filter({ hasText: 'Comida' }).click();
  await page.getByRole('button', { name: 'Inicio de comida / descanso' }).click();
  await page.getByRole('button', { name: 'Checar con cámara y GPS' }).click();
  await pose(125);
  const turnText3 = await page.getByText(/Gira el rostro hacia tu (izquierda|derecha)/).textContent();
  await pose(turnText3?.includes('izquierda') ? 20 : 235);
  await pose(125);
  await page.getByRole('status').waitFor();
  await shot(page, '07-tablet-1n.png');

  await page.getByRole('button', { name: 'Desvincular tablet' }).click();
  await page.getByRole('button', { name: 'Celular' }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();

  // 8. Panel RH: Revisión con evidencia cifrada lado a lado + Mapa de ruta con pines 1..3
  await page.goto(`${base}/login`);
  await page.getByLabel('Correo').fill('rh@demo.mx');
  await page.getByLabel('Contraseña').fill('Admin#2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Ver mapa de ruta' }).click();
  await page.getByLabel('Mapa de ruta de checadas').waitFor();
  const reviewRow = page.getByRole('row').filter({ hasText: 'Inicio de visita' });
  await reviewRow.getByRole('button', { name: 'Revisar' }).click();
  await page.getByRole('button', { name: 'Ver evidencia facial' }).click();
  await page.getByAltText('Captura temporal de la checada en revisión').waitFor();
  await page.getByAltText('Captura temporal de la checada en revisión').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -60));
  await shot(page, '08-revision-y-ruta.png');

  // Aprobar revisión y pasar a Prenómina
  await page.getByLabel('Motivo').fill('Visita confirmada con cliente');
  await page.getByRole('button', { name: 'Guardar revisión' }).click();
  await page.getByText('Se guardó la revisión.').waitFor();

  // 9. Prenómina calculada
  await page.getByLabel('Desde').fill('2026-11-30');
  await page.getByLabel('Hasta').fill('2026-12-06');
  await page.getByRole('button', { name: 'Aplicar fechas' }).click();
  await page.getByRole('button', { name: 'Incidencias' }).click();
  await page.getByRole('button', { name: 'Calcular incidencias' }).click();
  await page.getByText(/Cálculo guardado/).waitFor();
  // Justificar incidencias de la semana demo para mostrar importes reales en prenómina ($3,150.00 y $3,010.00)
  while (await page.getByRole('button', { name: 'Justificar' }).count() > 0) {
    await page.getByRole('button', { name: 'Justificar' }).first().click();
    await page.getByLabel('Motivo').fill('Asistencia regular');
    await page.getByRole('button', { name: 'Guardar justificación' }).click();
    await page.waitForTimeout(120);
  }
  await page.getByRole('button', { name: 'Prenómina' }).click();
  await page.getByRole('button', { name: 'Calcular vista previa' }).click();
  await page.getByText(/Reglas · versión/).waitFor();
  await shot(page, '09-incidencias-prenomina.png');

  await browser.close();
} finally {
  api.kill();
  web.kill();
}
