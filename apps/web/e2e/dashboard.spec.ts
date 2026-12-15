import { expect, test, type Page } from '@playwright/test';

test.skip(process.env.E2E_MFA === '1', 'Con verificación en dos pasos el acceso cambia');

const day = (date: string, status: string, firstIn: string | null = null) =>
  ({ date, status, firstIn, lastOut: null, lateMin: status === 'LATE' ? 20 : 0, review: false });

async function openPanel(page: Page) {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.clock.install({ time: new Date('2026-12-16T18:00:00Z') });
  await page.route('**/api/v1/reports/attendance?**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    const start = query.get('start')!;
    const end = query.get('end')!;
    const dates: string[] = [];
    for (let time = Date.parse(start); time <= Date.parse(end); time += 86_400_000) dates.push(new Date(time).toISOString().slice(0, 10));
    const employee = (id: string, name: string, branchId: string, status: string, firstIn: string | null) =>
      ({ id, number: id, name, branchId, days: dates.map((date) => day(date, date === '2026-12-16' ? status : 'REST', date === '2026-12-16' ? firstIn : null)) });
    return route.fulfill({ json: {
      start, end, dates, today: '2026-12-16', weekStartsOn: 1,
      branches: [{ id: 'norte', name: 'Norte' }, { id: 'sur', name: 'Sur' }],
      employees: [
        employee('1', 'Ana Ejemplo', 'norte', 'ON_TIME', '08:58'),
        employee('2', 'Luis Ejemplo', 'norte', 'LATE', '09:20'),
        employee('3', 'Marta Ejemplo', 'sur', 'NOT_CHECKED', null),
      ],
    } });
  });
  await page.goto('/login');
  await page.getByLabel('Correo').fill('rh@demo.mx');
  await page.getByLabel('Contraseña').fill('Admin#2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Panel de asistencia' })).toBeVisible();
}

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= 360);

test('el inicio resume el día, filtra por tarjeta, sucursal y nombre, y descarga Excel', async ({ page }) => {
  await openPanel(page);
  const list = page.getByRole('list', { name: 'Asistencia del día' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('button', { name: /Presentes/ })).toContainText('2');
  await page.getByRole('button', { name: /Retardos/ }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Luis Ejemplo');
  await page.getByRole('button', { name: /Retardos/ }).click();
  await page.getByLabel('Sucursal').selectOption('sur');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Sin checar');
  await page.getByLabel('Sucursal').selectOption('');
  await page.getByLabel('Buscar').fill('ana');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  let url = '';
  await page.route('**/api/v1/reports/asistencia.xlsx?**', (route) => {
    url = route.request().url();
    return route.fulfill({ body: 'archivo de prueba' });
  });
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  await expect.poll(() => url).toContain('start=2026-12-16&end=2026-12-16');
  expect(await fits(page)).toBe(true);
});

test('el calendario muestra semana, quincena y mes, con el detalle del día', async ({ page }) => {
  await openPanel(page);
  await page.getByRole('button', { name: 'Calendario', exact: true }).click();
  const calendar = page.getByRole('grid', { name: 'Calendario de asistencia' });
  await expect(calendar.getByRole('button')).toHaveCount(31);
  await calendar.getByRole('button', { name: /16 de diciembre/ }).click();
  await expect(page.getByRole('list', { name: 'Detalle del día' })).toContainText('Ana Ejemplo');
  await page.getByRole('button', { name: 'Semana', exact: true }).click();
  await expect(calendar.getByRole('button')).toHaveCount(7);
  await page.getByRole('button', { name: 'Quincena', exact: true }).click();
  await expect(calendar.getByRole('button')).toHaveCount(16);
  await page.getByLabel('Empleado').selectOption('2');
  await expect(calendar.getByRole('button', { name: /16 de diciembre/ })).toContainText('Retardo');
  expect(await fits(page)).toBe(true);
});
