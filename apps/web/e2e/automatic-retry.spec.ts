import { expect, test } from '@playwright/test';

test('reintenta la misma checada automática cuando se pierde la respuesta', async ({ page, context }) => {
  test.skip(process.env.E2E_BIOMETRICS !== '1', 'Requiere biometría sintética');
  test.setTimeout(50_000);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 19.43262, longitude: -99.13321, accuracy: 12 });
  await context.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 120;
      const ctx = canvas.getContext('2d')!; ctx.fillStyle = 'rgb(125,55,80)'; ctx.fillRect(0, 0, 120, 120);
      return canvas.captureStream(30);
    } });
  });
  const attempts: string[] = [];
  await page.route('**/api/v1/punches/automatic-face', async (route) => {
    attempts.push(route.request().postData() ?? '');
    if (attempts.length === 1) return route.abort('connectionreset');
    return route.fulfill({ status: 200, json: { id: crypto.randomUUID(), type: 'IN', status: 'OK',
      at: new Date().toISOString(), employeeName: 'Ana', reason: null } });
  });
  // Solo checa un equipo ya vinculado por RH: se simula con su código guardado.
  await context.addInitScript(() => localStorage.setItem('relochecador.device', 'a'.repeat(43)));
  await page.goto('/checar');
  await page.getByRole('button', { name: 'Abrir cámara' }).click();
  await expect(page.getByText('Checada registrada')).toBeVisible({ timeout: 25_000 });
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toBe(attempts[0]);
  expect(JSON.parse(attempts[0]!).attemptId).toMatch(/^[0-9a-f-]{36}$/);
});
