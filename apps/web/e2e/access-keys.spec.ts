import { expect, test, type Page } from '@playwright/test';

test.skip(process.env.E2E_BIOMETRICS === '1' || process.env.E2E_MFA === '1', 'Usa el modo base');

const key = 'ABCD-EFGH-JKLM';

async function asAndroid(page: Page, kind: 'EMPLOYEE' | 'BRANCH') {
  await page.addInitScript((access) => {
    (window as unknown as { ReloAndroid: object }).ReloAndroid = { access: () => JSON.stringify(access) };
  }, { key, deviceId: 'equipo-e2e-0001', kind });
}

test('el teléfono vuelve a entrar solo con la clave que recuerda la app', async ({ page }) => {
  await asAndroid(page, 'EMPLOYEE');
  let redeemed = '';
  let signedIn = false;
  const user = { id: 'u1', name: 'Ana', email: 'ana@equipo.relo', role: 'EMPLOYEE', companyId: 'c1' };
  await page.route('**/api/v1/access/redeem', (route) => {
    redeemed = route.request().postData() ?? '';
    signedIn = true;
    return route.fulfill({ json: { kind: 'EMPLOYEE', user } });
  });
  await page.route('**/api/v1/auth/me', (route) => route.fulfill(signedIn ? { json: user }
    : { status: 401, json: { statusCode: 401, error: 'Unauthorized', message: 'No autenticado' } }));
  await page.goto('/checador');
  await expect.poll(() => redeemed).not.toBe('');
  expect(JSON.parse(redeemed)).toEqual({ key, deviceId: 'equipo-e2e-0001' });
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toHaveCount(0);
});

test('la tablet de sucursal se vuelve a ligar sola con su clave', async ({ page }) => {
  await asAndroid(page, 'BRANCH');
  await page.route('**/api/v1/access/redeem', (route) => route.fulfill({ json: { kind: 'BRANCH', deviceToken: 'pase-de-prueba', branch: { id: 'b1', name: 'Centro' } } }));
  await page.route('**/api/v1/punches/capabilities', (route) => route.fulfill({ json: { faceRequired: true } }));
  await page.goto('/checar');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('relochecador.device'))).toBe('pase-de-prueba');
});

test('iPhone: el enlace pide el PIN de 6 dígitos una sola vez y luego entra', async ({ page }) => {
  const user = { id: 'u1', name: 'Ana', email: 'ana@equipo.relo', role: 'EMPLOYEE', companyId: 'c1' };
  const bodies: Array<Record<string, string>> = [];
  await page.route('**/api/v1/access/redeem', (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, string>;
    bodies.push(body);
    if (!body.pin) return route.fulfill({ status: 428, json: { statusCode: 428, error: 'Precondition Required', message: 'Escribe el PIN de 6 dígitos que te dio RH.' } });
    if (body.pin !== '123456') return route.fulfill({ status: 401, json: { statusCode: 401, error: 'Unauthorized', message: 'PIN incorrecto. Te quedan 4 intentos.' } });
    return route.fulfill({ json: { kind: 'EMPLOYEE', user } });
  });
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: user }));
  await page.goto(`/entrar#clave=${key}`);
  const pin = page.getByLabel('PIN de 6 dígitos');
  await expect(pin).toBeVisible();
  await expect(page.getByLabel('Clave', { exact: true })).toHaveCount(0);
  await pin.fill('000000');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toContainText('PIN incorrecto');
  await pin.fill('123456');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect.poll(() => bodies.at(-1)?.pin).toBe('123456');
  await expect(page).toHaveURL(/\/checador/);
});
