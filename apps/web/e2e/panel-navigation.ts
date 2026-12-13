import type { Page } from '@playwright/test';

export async function openSetting(page: Page, section: string) {
  const settings = page.getByRole('button', { name: 'Configuración', exact: true });
  if (await settings.getAttribute('aria-expanded') !== 'true') await settings.click();
  await page.getByRole('navigation', { name: 'Configuración', exact: true })
    .getByRole('button', { name: section, exact: true }).click();
}
