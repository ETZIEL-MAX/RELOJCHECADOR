import { expect, test } from '@playwright/test';

test('muestra asistencia semanal y resumen de prenómina en móvil', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.clock.install({ time: new Date('2026-12-16T18:00:00Z') });
  await page.goto('/login');
  await page.getByLabel('Correo').fill('rh@demo.mx');
  await page.getByLabel('Contraseña').fill('Admin#2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Panel de asistencia' })).toBeVisible();
  await page.route('**/api/v1/company', (route) => route.fulfill({ json: { id: 'empresa', name: 'Empresa', rfc: null, timezone: 'America/Mexico_City', state: null, weekStartsOn: 1 } }));
  await page.route('**/api/v1/punches?**', (route) => route.fulfill({ json: [{
    id: 'uno', employeeId: 'empleado', employeeName: 'Ana Ejemplo', type: 'IN', at: '2026-12-15T15:00:00Z',
    offlineCapturedAt: null, status: 'OK', reason: null,
  }] }));
  await page.getByRole('button', { name: 'Semana', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Asistencia de la semana' })).toBeVisible();
  await expect(page.getByText('Ana Ejemplo')).toBeVisible();
  await expect(page.getByText('Sin checadas', { exact: true })).toHaveCount(6);
  await expect(page.getByText('Un día sin checadas', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(page.getByText('Sin checadas', { exact: true })).toHaveCount(7);
  await page.getByRole('button', { name: 'Esta semana', exact: true }).click();
  await expect(page.getByText('Ana Ejemplo')).toBeVisible();
  let downloadUrl = '';
  await page.route('**/api/v1/reports/checadas.xlsx?**', (route) => {
    downloadUrl = route.request().url();
    return route.fulfill({ status: 200, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: 'archivo de prueba' });
  });
  await page.getByRole('button', { name: 'Descargar esta semana en Excel' }).click();
  await expect.poll(() => downloadUrl).toContain('start=2026-12-14');
  expect(downloadUrl).toContain('end=2026-12-20');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: 'Prenómina', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Resumen de asistencia' })).toBeVisible();
  await expect(page.getByText('1 checadas', { exact: false })).toBeVisible();
});

