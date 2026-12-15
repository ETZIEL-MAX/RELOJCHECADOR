import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_BIOMETRICS === '1' || process.env.E2E_MFA === '1', 'Usa el modo base');

test('sin reconocimiento facial en el servidor, /checar lleva a checar con ubicación', async ({ page }) => {
  await page.route('**/api/v1/punches/capabilities', (route) => route.fulfill({ json: { faceRequired: false } }));
  await page.goto('/checar');
  await expect(page).toHaveURL(/\/checador$/);
});

test('con reconocimiento facial en el servidor, /checar se queda en la pantalla de la cámara', async ({ page }) => {
  await page.route('**/api/v1/punches/capabilities', (route) => route.fulfill({ json: { faceRequired: true } }));
  await page.goto('/checar');
  await expect(page.getByRole('heading', { name: 'Checar con cámara' })).toBeVisible();
  await expect(page).toHaveURL(/\/checar$/);
});
