import { expect, test, type Page } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';

async function password(page: Page, email = 'rh@demo.mx') {
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill('Admin#2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test('RH configura MFA, bloquea el código repetido y usa un código de recuperación una sola vez', async ({ page }) => {
  test.skip(process.env.E2E_MFA !== '1', 'Requiere que MFA sea obligatorio');
  await page.goto('/login');
  await password(page);
  await expect(page.getByRole('img', { name: 'Código QR para la app autenticadora' })).toBeVisible();
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
  await page.getByText('Introducir la clave manualmente').click();
  const secret = (await page.locator('.mfa-key').textContent())!;
  const totp = new TOTP({ secret: Secret.fromBase32(secret) });
  const initialCode = totp.generate();
  await page.getByLabel('Código de la app').fill(initialCode);
  await page.getByRole('button', { name: 'Verificar código' }).click();
  await expect(page.getByRole('heading', { name: 'Códigos de recuperación' })).toBeVisible();
  const codes = await page.locator('.recovery-codes code').allTextContents();
  expect(codes).toHaveLength(8);
  await page.getByRole('button', { name: 'Ya guardé mis códigos' }).click();
  await expect(page.getByRole('heading', { name: 'Panel de asistencia' })).toBeVisible();
  await page.getByRole('button', { name: 'Salir' }).click();

  await password(page);
  await expect(page.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible();
  await page.getByLabel('Código de la app o de recuperación').fill(initialCode);
  await page.getByRole('button', { name: 'Verificar código' }).click();
  await expect(page.getByRole('alert')).toContainText('ya utilizado');
  await page.getByLabel('Código de la app o de recuperación').fill(codes[0]!);
  await page.getByRole('button', { name: 'Verificar código' }).click();
  await expect(page.getByRole('heading', { name: 'Panel de asistencia' })).toBeVisible();
  await page.getByRole('button', { name: 'Salir' }).click();

  await password(page);
  await page.getByLabel('Código de la app o de recuperación').fill(codes[0]!);
  await page.getByRole('button', { name: 'Verificar código' }).click();
  await expect(page.getByRole('alert')).toContainText('ya utilizado');
  await page.getByRole('button', { name: 'Volver al inicio de sesión' }).click();
  await password(page, 'ana@demo.mx');
  await expect(page.getByRole('heading', { name: 'Registrar checada' })).toBeVisible();
});
