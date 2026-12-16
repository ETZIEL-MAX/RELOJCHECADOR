import type { Page } from '@playwright/test';

export async function openSetting(page: Page, section: string) {
  if (section === 'Empleados') {
    await page.getByRole('button', { name: 'Empleados', exact: true }).click();
    return;
  }
  // «Agregar dispositivo» es una de las primeras opciones del panel.
  if (section === 'Tablets' || section === 'Enlaces para checar') {
    await page.getByRole('navigation', { name: 'Secciones del panel' }).getByRole('button', { name: 'Agregar dispositivo', exact: true }).click();
    const label = section === 'Tablets' ? 'Tablet de sucursal' : 'Teléfono de un empleado';
    await page.getByRole('navigation', { name: 'Agregar dispositivo', exact: true }).getByRole('button', { name: label, exact: true }).click();
    return;
  }
  const settings = page.getByRole('button', { name: 'Configuración', exact: true });
  if (await settings.getAttribute('aria-expanded') !== 'true') await settings.click();
  await page.getByRole('navigation', { name: 'Configuración', exact: true })
    .getByRole('button', { name: section, exact: true }).click();
}
