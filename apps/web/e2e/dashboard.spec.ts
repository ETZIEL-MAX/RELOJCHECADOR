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

test('el reporte de horas muestra quién debe horas y abre la hoja para imprimir y firmar', async ({ page }) => {
  await openPanel(page);
  const days = (worked: number) => ['2026-12-14', '2026-12-15'].map((date) => ({ date, code: worked ? 'A' : 'F', expectedMinutes: 480,
    in: worked ? '09:00' : null, out: worked ? '18:00' : null, breakMinutes: worked ? 60 : 0, workedMinutes: worked, missingMinutes: 480 - worked }));
  await page.route('**/api/v1/hours/report?**', (route) => route.fulfill({ json: { company: 'Empresa de prueba', start: '2026-12-14', end: '2026-12-15', skipped: 1, rows: [
    { employeeId: 'b', number: '2', name: 'Beto Faltista', expectedMinutes: 960, workedMinutes: 0, missingMinutes: 960, absences: 2, lates: 0, earlyLeaveMinutes: 0, overtimeHours: 0, days: days(0) },
    { employeeId: 'a', number: '1', name: 'Ana Cumplida', expectedMinutes: 960, workedMinutes: 960, missingMinutes: 0, absences: 0, lates: 0, earlyLeaveMinutes: 0, overtimeHours: 0, days: days(480) },
  ] } }));
  await page.evaluate(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed += 1; }; });
  await page.getByRole('button', { name: 'Inicio', exact: true }).click();
  await page.getByRole('navigation', { name: 'Inicio' }).getByRole('button', { name: 'Horas por empleado' }).click();
  await expect(page.getByRole('heading', { name: 'Horas por empleado' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Resumen del periodo' })).toContainText('16 h 00 min');
  await expect(page.getByRole('list').filter({ hasText: 'Beto Faltista' }).first()).toContainText('16 h 00 min');
  await expect(page.getByText('1 empleado(s) no aparecen')).toBeVisible();
  let excel = '';
  await page.route('**/api/v1/hours/report.xlsx?**', (route) => { excel = route.request().url(); return route.fulfill({ body: 'archivo de prueba' }); });
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  await expect.poll(() => excel).toContain('/hours/report.xlsx?start=2026-12-16&end=2026-12-16');
  await page.getByRole('row').filter({ hasText: 'Ana Cumplida' }).getByRole('button', { name: 'Imprimir para firmar' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  const sheet = page.locator('.print-sheet');
  await expect(sheet).toHaveCount(1);
  await expect(sheet).toContainText('Empresa de prueba');
  await expect(sheet).toContainText('Ana Cumplida');
  await expect(sheet).toContainText('Firma del empleado');
  expect(await fits(page)).toBe(true);
});

test('un equipo que entró con clave de RH solo ve el checador, sin panel, nómina ni horas', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('relochecador.access')) localStorage.setItem('relochecador.access', JSON.stringify({ key: 'ABCD-EFGH', deviceId: 'd1', kind: 'EMPLOYEE' })); });
  for (const path of ['/', '/panel', '/login', '/horas', '/contrasena']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/checador$/);
  }
  await expect(page.getByRole('link', { name: 'RELOchecador' })).toHaveCount(0);
  await expect(page.getByText(/nómina|prenómina/i)).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem('relochecador.access', JSON.stringify({ key: 'ABCD-EFGH', deviceId: 'd1', kind: 'BRANCH' })));
  await page.goto('/panel');
  await expect(page).toHaveURL(/\/checar$/);
});
