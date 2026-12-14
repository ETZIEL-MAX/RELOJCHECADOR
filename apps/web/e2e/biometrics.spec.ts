import { expect, test, type Page } from '@playwright/test';
import { openSetting } from './panel-navigation.js';

const inside = { latitude: 19.43262, longitude: -99.13321, accuracy: 12 };
const outside = { latitude: 19.45, longitude: -99.133209, accuracy: 15 };
const front = 125;
const left = 20;
const right = 235;

async function login(page: Page, email: string) {
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill('Admin#2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function pose(page: Page, red: number, green = 55) {
  const button = page.getByRole('button', { name: 'Capturar foto' });
  await expect(button).toBeEnabled();
  await page.evaluate(async ([r, g]) => {
    const video = document.querySelector('video')!;
    const frame = new Promise<void>((resolve) => video.requestVideoFrameCallback(() => resolve()));
    window.dispatchEvent(new CustomEvent('camera-pose', { detail: [r, g] }));
    await frame;
  }, [red, green]);
  await button.click();
}

async function capturePunch(page: Page, green = 55) {
  await page.getByRole('button', { name: 'Checar con cámara y GPS' }).click();
  await expect(page.getByText('Mira de frente', { exact: true })).toBeVisible();
  await pose(page, front, green);
  const turn = page.getByText(/Gira el rostro hacia tu (izquierda|derecha)/);
  await expect(turn).toBeVisible();
  await pose(page, (await turn.textContent())?.includes('izquierda') ? left : right, green);
  await expect(page.getByText('Vuelve a mirar de frente')).toBeVisible();
  await pose(page, front, green);
}

test('RH registra y revoca un rostro. Cámara y geocerca verifican checadas móviles y de tablet', async ({ page, context }) => {
  test.skip(process.env.E2E_BIOMETRICS !== '1', 'Requiere la biometría sintética del servidor E2E');
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(inside);
  await context.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 120;
        const ctx = canvas.getContext('2d')!;
        let red = 125;
        let green = 55;
        const change = (event: Event) => { [red, green] = (event as CustomEvent<[number, number]>).detail; };
        const paint = () => {
          ctx.fillStyle = `rgb(${red}, ${green}, 80)`;
          ctx.fillRect(0, 0, 120, 120);
        };
        paint();
        const stream = canvas.captureStream(30);
        window.addEventListener('camera-pose', change);
        const timer = window.setInterval(() => {
          if (stream.getVideoTracks()[0]?.readyState === 'live') paint();
          else {
            window.clearInterval(timer);
            window.removeEventListener('camera-pose', change);
          }
        }, 20);
        return stream;
      },
    });
  });

  await page.goto('/login');
  await login(page, 'rh@demo.mx');
  await openSetting(page, 'Empresa');
  expect((await context.cookies()).find(({ name }) => name === 'relo-session')).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  await page.getByLabel('Cola sin conexión (Offline PWA)').check();
  await page.getByRole('button', { name: 'Guardar opciones' }).click();
  await expect(page.getByText('Opciones de campo guardadas.')).toBeVisible();
  await openSetting(page, 'Empleados');
  const ana = page.getByRole('row').filter({ hasText: 'Ana' });
  await ana.getByRole('button', { name: 'Registro facial' }).click();
  await expect(page.getByText('Sin registro facial.')).toBeVisible();
  await page.getByLabel('Versión del aviso de privacidad').fill('EO-2026');
  await page.getByRole('checkbox', { name: /autorizó el registro/ }).check();
  await page.getByRole('button', { name: 'Iniciar captura facial' }).click();
  await pose(page, front);
  await pose(page, left);
  await pose(page, right);
  await expect(page.getByText('Rostro registrado.')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar registro facial' }).click();

  await context.setGeolocation(outside);
  await page.goto('/checar');
  await page.getByRole('button', { name: 'Usar mi teléfono' }).click();
  await page.getByRole('button', { name: 'Abrir cámara' }).click();
  await pose(page, front);
  const mobileTurn = page.getByText(/Gira el rostro hacia tu (izquierda|derecha)/);
  await expect(mobileTurn).toBeVisible();
  await pose(page, (await mobileTurn.textContent())?.includes('izquierda') ? left : right);
  await pose(page, front);
  await expect(page.getByRole('status')).toContainText('fuera del área permitida');
  await context.setGeolocation(inside);
  await page.goto('/panel');

  await openSetting(page, 'Tablets');
  await page.getByLabel('Nombre').fill('Kiosco biométrico');
  await page.getByRole('combobox', { name: /Sucursal/ }).selectOption({ label: 'Matriz' });
  await page.getByRole('button', { name: 'Registrar tablet' }).click();
  const deviceToken = await page.getByLabel('Copia el token para vincular la tablet').inputValue();
  await page.getByRole('button', { name: 'Vincular este navegador' }).click();
  await expect(page.getByRole('button', { name: 'Abrir cámara' })).toBeVisible();
  await page.getByText('Opciones de RH').click();
  await page.getByRole('button', { name: 'Desvincular dispositivo' }).click();
  await page.getByText('Vincular equipo fijo de la sucursal').click();
  await page.getByRole('link', { name: 'Vincular desde el panel' }).click();
  await expect(page.getByRole('heading', { name: 'Tablets y dispositivos' })).toBeVisible();
  await page.getByRole('button', { name: 'Salir' }).click();
  await login(page, 'ana@demo.mx');

  await context.setGeolocation(outside);
  await capturePunch(page);
  await expect(page.getByRole('status')).toContainText('Estás fuera del área permitida');

  await context.setGeolocation(inside);
  await capturePunch(page, 175);
  await expect(page.getByRole('status')).toContainText('El rostro no coincide');

  const receipt = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/api/v1/punches'));
  await capturePunch(page);
  const original = await receipt;
  await expect(page.getByRole('status')).toContainText('Aprobada');
  await expect(page.getByText('Mis checadas de hoy')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salida', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Consentimiento expreso LFPDPPP desde el checador móvil
  await page.getByText('Aviso de privacidad y protección de datos', { exact: true }).click();
  await page.getByRole('button', { name: 'Aceptar aviso de privacidad (LFPDPPP)' }).click();
  await expect(page.getByText(/Consentimiento expreso registrado/)).toBeVisible();

  // Checada con GPS sospechoso (accuracy = 0) cae en REVIEW y retiene temporalmente 1 foto cifrada para RH
  await context.setGeolocation({ ...inside, accuracy: 0 });
  await page.locator('summary').filter({ hasText: 'Comida' }).click();
  await page.getByRole('button', { name: 'Inicio de comida / descanso' }).click();
  const reviewRespPromise = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith('/api/v1/punches'));
  await capturePunch(page);
  const reviewPunch = await (await reviewRespPromise).json() as { id: string; hasReviewPhoto: boolean };
  expect(reviewPunch.hasReviewPhoto).toBe(true);
  await context.setGeolocation(inside);

  const replay = await page.request.post(original.url(), {
    headers: { origin: new URL(original.url()).origin },
    data: original.postDataJSON(),
  });
  expect(replay.status()).toBe(200);
  await expect(replay.json()).resolves.toMatchObject({ status: 'OK' });
  const modifiedReplay = await page.request.post(original.url(), {
    headers: { origin: new URL(original.url()).origin },
    data: { ...original.postDataJSON(), offlineId: crypto.randomUUID() },
  });
  expect(modifiedReplay.status()).toBe(409);
  await expect(modifiedReplay.json()).resolves.toMatchObject({ message: expect.stringContaining('ya se usó') });

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Guardar checada sin conexión' }).click();
  await expect(page.getByText('Checada sin conexión guardada para revisión al reconectar.')).toBeVisible();
  const synced = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith('/api/v1/punches'));
  await context.setOffline(false);
  const syncedResponse = await synced;
  const pending = await syncedResponse.json();
  expect(syncedResponse.status()).toBe(201);
  expect(pending).toMatchObject({ status: 'REVIEW', reason: 'OFFLINE_SYNC' });
  const syncRequest = syncedResponse.request();
  const resend = await page.request.post(syncRequest.url(), {
    headers: { origin: new URL(syncRequest.url()).origin },
    data: syncRequest.postDataJSON(),
  });
  await expect(resend.json()).resolves.toMatchObject({ id: pending.id, status: 'REVIEW' });
  await expect(page.getByRole('button', { name: /Sincronizar pendientes/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Tablet de sucursal' }).click();
  await page.getByLabel('Token de la tablet').fill(deviceToken);
  await page.getByRole('button', { name: 'Vincular tablet' }).click();

  // Modo 1:N en tablet: sin escribir número de empleado identifica a Ana por su rostro
  await expect(page.getByLabel('Número de empleado')).toHaveCount(0);
  await page.locator('summary').filter({ hasText: 'Comida' }).click();
  await page.getByRole('button', { name: 'Fin de comida / descanso' }).click();
  await capturePunch(page);
  await expect(page.getByRole('status')).toContainText('Aprobada');
  await expect(page.getByRole('status')).toContainText('Ana');

  // Otra checada se identifica por rostro y se limpia al terminar.
  await page.getByRole('button', { name: 'Salida', exact: true }).click();
  await capturePunch(page);
  await expect(page.getByRole('status')).toContainText('Aprobada');
  await expect(page.getByLabel('Número de empleado')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0, { timeout: 7000 });
  await expect(page.getByRole('button', { name: 'Entrada', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Desvincular tablet' }).click();
  await page.getByRole('button', { name: 'Celular' }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await page.goto('/login');
  await login(page, 'rh@demo.mx');

  // RH consulta la evidencia facial cifrada de la checada en REVIEW y al aprobarla se borra al instante la captura temporal
  const reviewRow = page.getByRole('row').filter({ hasText: 'Inicio de comida / descanso' });
  await reviewRow.getByRole('button', { name: 'Revisar' }).click();
  await page.getByRole('button', { name: 'Ver evidencia facial' }).click();
  await expect(page.getByAltText('Foto frontal de referencia del empleado')).toBeVisible();
  await expect(page.getByAltText('Captura temporal de la checada en revisión')).toBeVisible();
  await page.getByLabel('Motivo').fill('Identidad confirmada con evidencia cifrada');
  await page.getByRole('button', { name: 'Guardar revisión' }).click();
  await expect(page.getByText('Se guardó la revisión.')).toBeVisible();
  const afterReview = await page.request.get(new URL(`/api/v1/punches/${reviewPunch.id}/evidence`, page.url()).href);
  expect(afterReview.status()).toBe(200);
  await expect(afterReview.json()).resolves.toMatchObject({ status: 'OK', reviewPhoto: null });

  await openSetting(page, 'Empleados');
  const luis = page.getByRole('row').filter({ hasText: 'Luis' });
  await luis.getByRole('button', { name: 'Registro facial' }).click();
  await page.getByRole('button', { name: 'Subir una foto' }).click();
  await page.getByLabel('Versión del aviso de privacidad').fill('EO-2026');
  await page.getByRole('checkbox', { name: /autorizó el registro/ }).check();
  async function uploadPortrait(red: number) {
    const png = await page.evaluate((value) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 120;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = `rgb(${value}, 150, 80)`;
      ctx.fillRect(0, 0, 120, 120);
      return canvas.toDataURL('image/png').split(',')[1]!;
    }, red);
    await page.getByLabel('Foto del empleado').setInputFiles({
      name: 'empleado.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
    });
    await page.getByRole('button', { name: 'Guardar foto' }).click();
  }
  await uploadPortrait(left);
  await expect(page.getByText('Elige una foto en la que el empleado mire de frente.')).toBeVisible();
  await uploadPortrait(front);
  await expect(page.getByText('Rostro registrado.')).toBeVisible();

  await page.goto('/checar');
  await page.getByText('Vincular equipo fijo de la sucursal').click();
  await page.getByLabel('Código del dispositivo').fill(deviceToken);
  await page.getByRole('button', { name: 'Vincular dispositivo' }).click();
  await expect(page.getByLabel('Número de empleado')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Abrir cámara' })).toBeVisible();

  async function stationCapture() {
    await page.getByRole('button', { name: 'Abrir cámara' }).click();
    await expect(page.getByLabel('Vista previa de la cámara')).toBeVisible();
    await expect(page.getByText('Opciones de RH')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Checar con cámara' })).toHaveCount(0);
    await pose(page, front, 150);
    const turn = page.getByText(/Gira el rostro hacia tu (izquierda|derecha)/);
    await expect(turn).toBeVisible();
    await pose(page, (await turn.textContent())?.includes('izquierda') ? left : right, 150);
    await pose(page, front, 150);
  }

  const firstStationRequest = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith('/api/v1/punches'));
  await stationCapture();
  const firstStation = await firstStationRequest;
  expect(firstStation.status()).toBe(201);
  expect(firstStation.request().postDataJSON()).not.toHaveProperty('employeeNumber');
  const firstReceipt = await firstStation.json();
  expect(firstReceipt).toMatchObject({ employeeName: expect.stringContaining('Luis'), type: 'IN', status: 'OK' });
  const stationReplay = await page.request.post(firstStation.url(), {
    headers: { 'x-device-token': deviceToken }, data: firstStation.request().postDataJSON(),
  });
  expect(stationReplay.status()).toBe(200);
  await expect(stationReplay.json()).resolves.toMatchObject({ id: firstReceipt.id });

  await context.setOffline(true);
  await stationCapture();
  await expect(page.getByText(/Checadas guardadas en este dispositivo: 1/)).toBeVisible();
  if (process.env.E2E_OFFLINE_SHELL === '1') {
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Abrir cámara' })).toBeVisible();
    await expect(page.getByText(/Checadas guardadas en este dispositivo: 1/)).toBeVisible();
  }
  const offlineResponse = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith('/api/v1/punches'));
  await context.setOffline(false);
  const syncedStation = await offlineResponse;
  expect([200, 201]).toContain(syncedStation.status());
  const offlineReceipt = await syncedStation.json();
  expect(offlineReceipt).toMatchObject({ type: 'OUT', status: 'REVIEW', reason: 'OFFLINE_SYNC', hasReviewPhoto: true });
  expect(offlineReceipt.offlineCapturedAt).toBeTruthy();
  await expect(page.getByText('Checada recibida para revisión')).toBeVisible();
  await expect(page.getByText(/Checadas guardadas en este dispositivo/)).toHaveCount(0);

  await page.goto('/panel');
  await openSetting(page, 'Empleados');
  await ana.getByRole('button', { name: 'Registro facial' }).click();
  await page.getByRole('button', { name: 'Eliminar registro facial' }).click();
  await page.getByRole('button', { name: 'Confirmar eliminación' }).click();
  await expect(page.getByText('Sin registro facial.')).toBeVisible();
});
