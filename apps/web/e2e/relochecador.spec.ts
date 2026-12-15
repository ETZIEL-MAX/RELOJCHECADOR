import { expect, test } from '@playwright/test';
import { openSetting } from './panel-navigation.js';

/** Semana en curso y anterior (lunes a domingo): con fechas fijas la prueba caducaba. */
const week = (() => {
  const today = new Date(`${new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date())}T12:00:00Z`);
  const day = (offset: number) => new Date(today.getTime() + (offset - ((today.getUTCDay() + 6) % 7)) * 86_400_000).toISOString().slice(0, 10);
  return { thisMonday: day(0), thisSunday: day(6), lastMonday: day(-7), lastSunday: day(-1) };
})();

// Coordenadas semilla de la sucursal Matriz en createInMemoryPlatformDeps / seed.ts
const MATRIZ_INSIDE = { latitude: 19.43262, longitude: -99.13321, accuracy: 12 };
const MATRIZ_OUTSIDE = { latitude: 19.45, longitude: -99.133209, accuracy: 15 };

test.describe('RELOchecador E2E: empleados, geolocalización y prenómina', () => {
  test.skip(process.env.E2E_BIOMETRICS === '1' || process.env.E2E_MFA === '1', 'Flujos base del entorno de desarrollo');

  test('en celular se distinguen las acciones principales y el panel se lee sin desplazar de lado', async ({ page, context }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation(MATRIZ_INSIDE);
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Abrir mi cuenta de empleado' })).toHaveCount(0);
    await page.goto('/checador');
    await page.getByRole('link', { name: 'Iniciar sesión' }).click();
    await page.getByLabel('Correo').fill('ana@demo.mx');
    await page.getByLabel('Contraseña').fill('Admin#2026');
    await page.getByRole('button', { name: 'Mostrar clave' }).click();
    await expect(page.getByLabel('Contraseña')).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Ocultar clave' }).click();
    await page.getByRole('button', { name: 'Entrar' }).click();
    const exit = page.getByRole('button', { name: 'Salida', exact: true });
    await exit.click();
    await expect(exit).toHaveAttribute('aria-pressed', 'true');
    expect((await exit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByText('Vas a registrar salida.')).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();

    await page.goto('/login');
    await page.getByLabel('Correo').fill('rh@demo.mx');
    await page.getByLabel('Contraseña').fill('Admin#2026');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Panel de asistencia' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Empleados', exact: true })).toBeVisible();
    await openSetting(page, 'Empleados');
    const row = page.getByRole('row').filter({ hasText: 'Ana' });
    await expect(row.getByText('Sucursal', { exact: true })).toBeVisible();
    await row.getByText('Más acciones', { exact: true }).click();
    await expect(row.getByRole('button', { name: 'Acceso móvil' })).toBeVisible();
    // RH genera la clave del teléfono: se muestra una sola vez junto con la empresa que debe escribir el empleado.
    await page.route('**/api/v1/access-info', (route) => route.fulfill({ json: { empresa: 'test' } }));
    await page.route('**/api/v1/access-keys', (route) => route.request().method() === 'GET' ? route.fulfill({ json: [] })
      : route.fulfill({ status: 201, json: { id: crypto.randomUUID(), kind: 'EMPLOYEE', label: 'Ana', employeeId: null, branchId: null,
        linked: false, linkedAt: null, createdAt: new Date().toISOString(), key: 'ABCD-EFGH-JKLM' } }));
    await row.getByRole('button', { name: 'Clave del teléfono' }).click();
    await page.getByRole('button', { name: 'Generar clave', exact: true }).click();
    await expect(page.getByLabel('Clave', { exact: true })).toHaveValue('ABCD-EFGH-JKLM');
    await expect(page.getByLabel('Empresa')).toHaveValue('test');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await openSetting(page, 'Sucursales');
    await page.getByRole('button', { name: 'Clave de la tablet' }).first().click();
    await expect(page.getByRole('heading', { name: /Clave de la tablet de/ })).toBeVisible();
  });
  test('RH crea sucursal con mapa de geocerca, da de alta un empleado, emite acceso móvil y el empleado activa su cuenta y checa', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 19.427025, longitude: -99.167665, accuracy: 10 });

    await page.goto('/login');
    await page.getByLabel('Correo').fill('rh@demo.mx');
    await page.getByLabel('Contraseña').fill('Admin#2026');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.getByRole('heading', { name: 'Panel de asistencia' })).toBeVisible();

    // 1. Crear sucursal con geocerca y verificar render del mapa Leaflet
    await openSetting(page, 'Sucursales');
    await page.getByRole('button', { name: 'Nueva sucursal' }).click();
    await page.getByLabel('Nombre').fill('Sucursal Reforma');
    await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
    await expect(page.getByText('Ubicación lista.', { exact: false })).toBeVisible();
    await page.getByText('Coordenadas y distancia permitida', { exact: true }).click();
    await expect(page.getByLabel('Latitud')).toHaveValue('19.427025');
    await expect(page.getByLabel('Longitud')).toHaveValue('-99.167665');
    await page.getByLabel('Radio en metros').fill('120');
    await page.getByLabel('Precisión máxima en metros').fill('80');
    await page.getByRole('button', { name: 'Elegir ubicación en el mapa' }).click();
    await expect(page.getByLabel('Mapa de la geocerca')).toBeVisible();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();

    await expect(page.getByRole('cell', { name: 'Sucursal Reforma' })).toBeVisible();

    // 2. Dar de alta un empleado asignado a Sucursal Reforma y horario Oficina
    await openSetting(page, 'Empleados');
    await page.getByRole('button', { name: 'Nuevo empleado' }).click();
    await page.getByLabel('Número de empleado').fill('0050');
    await page.getByLabel('Nombre completo').fill('Carlos Vega');
    await page.getByLabel('Salario diario (MXN)').fill('650');
    await page.getByRole('combobox', { name: /Sucursal base/ }).selectOption({ label: 'Sucursal Reforma' });
    await page.getByRole('combobox', { name: /Horario/ }).selectOption({ label: 'Oficina' });
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();

    const employeeRow = page.getByRole('row').filter({ hasText: 'Carlos Vega' });
    await expect(employeeRow).toBeVisible();

    // 3. Emitir acceso móvil (contraseña temporal de un solo uso)
    await employeeRow.getByText('Más acciones', { exact: true }).click();
    await employeeRow.getByRole('button', { name: 'Acceso móvil' }).click();
    await page.getByLabel('Correo del empleado').fill('carlos@demo.mx');
    await page.getByRole('button', { name: 'Crear acceso' }).click();

    const tempPassword = await page.getByLabel('Contraseña temporal').inputValue();
    expect(tempPassword).toHaveLength(24);
    await page.getByRole('button', { name: 'Cerrar acceso móvil' }).click();
    await page.getByRole('button', { name: 'Salir' }).click();

    // 4. El empleado entra con su contraseña temporal, la cambia y hace su primera checada GPS en Sucursal Reforma
    await page.getByLabel('Correo').fill('carlos@demo.mx');
    await page.getByLabel('Contraseña').fill(tempPassword);
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.getByRole('heading', { name: 'Cambiar contraseña' })).toBeVisible();
    await page.getByLabel('Contraseña actual').fill(tempPassword);
    await page.getByLabel('Nueva contraseña', { exact: true }).fill('ClaveSegura#2026!');
    await page.getByLabel('Confirma la nueva contraseña').fill('ClaveSegura#2026!');
    await page.getByRole('button', { name: 'Guardar contraseña' }).click();

    await expect(page.getByRole('heading', { name: 'Registrar checada' })).toBeVisible();
    await expect(page.getByText('Carlos Vega')).toBeVisible();
    await page.getByRole('button', { name: 'Checar con GPS' }).click();
    await expect(page.getByRole('status')).toContainText('En revisión');
  });

  test('Geolocalización rechaza fuera de geocerca, acepta dentro de geocerca (celular y tablet) y RH aprueba en panel', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['geolocation']);

    // 1. Empleada Ana intenta checar FUERA de la geocerca de Matriz (~1.9 km lejos)
    await context.setGeolocation(MATRIZ_OUTSIDE);
    await page.goto('/login?destino=checador');
    await page.getByLabel('Correo').fill('ana@demo.mx');
    await page.getByLabel('Contraseña').fill('Admin#2026');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.getByRole('heading', { name: 'Registrar checada' })).toBeVisible();
    await page.getByRole('button', { name: 'Checar con GPS' }).click();
    await expect(page.getByRole('status')).toContainText('Rechazada');
    await expect(page.getByRole('status')).toContainText('Estás fuera del área permitida de tu sucursal.');

    // 2. Ana se acerca DENTRO del radio de 100 m de Matriz y vuelve a checar
    await context.setGeolocation(MATRIZ_INSIDE);
    await page.getByRole('button', { name: 'Checar con GPS' }).click();
    await expect(page.getByRole('status')).toContainText('En revisión');
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();

    // 3. RH registra una Tablet fija en Matriz, vincula el kiosco y checa para el empleado 0002
    await page.goto('/login');
    await page.getByLabel('Correo').fill('rh@demo.mx');
    await page.getByLabel('Contraseña').fill('Admin#2026');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await openSetting(page, 'Tablets');
    await page.getByLabel('Nombre').fill('Kiosco Recepción');
    await page.getByRole('combobox', { name: /Sucursal/ }).selectOption({ label: 'Matriz' });
    await page.getByRole('button', { name: 'Registrar tablet' }).click();

    const deviceToken = await page.getByLabel('Copia el token para vincular la tablet').inputValue();
    expect(deviceToken).toHaveLength(43);

    await page.getByRole('link', { name: 'Abrir checador' }).click();
    await page.getByRole('button', { name: 'Tablet de sucursal' }).click();
    await page.getByLabel('Token de la tablet').fill(deviceToken);
    await page.getByRole('button', { name: 'Vincular tablet' }).click();

    await page.getByLabel('Número de empleado').fill('0002');
    await page.getByRole('button', { name: 'Checar con GPS' }).click();
    await expect(page.getByRole('status')).toContainText('En revisión');

    // 4. RH vuelve al panel y aprueba la checada pendiente
    await page.goto('/panel');
    await page.getByRole('button', { name: 'Checadas', exact: true }).click();
    const luisPunchRow = page.getByRole('row').filter({ hasText: 'Luis' }).first();
    await expect(luisPunchRow).toContainText('En revisión');
    await luisPunchRow.getByRole('button', { name: 'Revisar' }).click();
    await page.getByLabel('Decisión').selectOption('OK');
    await page.getByLabel('Motivo').fill('Verificado en sucursal Matriz');
    await page.getByRole('button', { name: 'Guardar revisión' }).click();

    await expect(page.getByText('Se guardó la revisión.')).toBeVisible();
    await expect(luisPunchRow).toContainText('Aprobada');
  });

  test('RH calcula incidencias de la semana, justifica una falta y consulta la vista previa de prenómina', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Correo').fill('rh@demo.mx');
    await page.getByLabel('Contraseña').fill('Admin#2026');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await page.getByRole('button', { name: 'Nómina', exact: true }).click();
    await page.getByRole('button', { name: 'Incidencias', exact: true }).click();
    await page.getByText('Cambiar fechas', { exact: true }).click();
    // Si hay checadas sin revisar en la semana actual (2026-12-07..13), el sistema bloquea el cálculo
    await page.getByLabel('Desde').fill(week.thisMonday);
    await page.getByLabel('Hasta').fill(week.thisSunday);
    await page.getByRole('button', { name: 'Aplicar fechas' }).click();
    await page.getByRole('button', { name: 'Calcular incidencias' }).click();
    await expect(page.getByRole('alert')).toContainText('Hay checadas pendientes de revisión');

    // En la semana previa completa (2026-11-30..2026-12-06) calcula, justifica y previsualiza prenómina
    await page.getByLabel('Desde').fill(week.lastMonday);
    await page.getByLabel('Hasta').fill(week.lastSunday);
    await page.getByRole('button', { name: 'Aplicar fechas' }).click();

    await page.getByRole('button', { name: 'Calcular incidencias' }).click();
    await expect(page.getByText(/Cálculo guardado\. Incidencias nuevas:/)).toBeVisible();

    const firstRow = page.locator('tbody tr').first();
    await firstRow.getByRole('button', { name: 'Justificar' }).click();
    await page.getByLabel('Motivo').fill('Permiso médico autorizado');
    await page.getByRole('button', { name: 'Guardar justificación' }).click();
    await expect(page.getByText('Se guardó la justificación.')).toBeVisible();

    await page.getByRole('button', { name: 'Prenómina' }).click();
    await page.getByRole('button', { name: 'Calcular vista previa' }).click();
    await expect(page.getByText(/Reglas · versión/)).toBeVisible();
    await expect(page.getByRole('cell', { name: /0001 · Ana/ })).toBeVisible();
  });

  test('Dispositivo no fijo (ruta), vendedor en campo y checada de comida lejos de sucursal', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 19.35, longitude: -99.18, accuracy: 15 });

    await page.goto('/login');
    await page.getByLabel('Correo').fill('rh@demo.mx');
    await page.getByLabel('Contraseña').fill('Admin#2026');
    await page.getByRole('button', { name: 'Entrar' }).click();

    // 1. Configurar datos de la única empresa y crear empleado con modalidad Vendedor en campo
    await openSetting(page, 'Empresa');
    await page.getByLabel('Razón social').fill('Comercializadora Ruta Sur');
    await page.getByLabel('RFC (opcional)').fill('crs210415ab9');
    await page.getByLabel('Estado (ISN)').fill('CDMX');
    await page.getByRole('button', { name: 'Guardar datos de empresa' }).click();
    await expect(page.getByText('Datos de la empresa guardados.')).toBeVisible();
    await expect(page.getByLabel('RFC (opcional)')).toHaveValue('CRS210415AB9');

    await openSetting(page, 'Empleados');
    await page.getByRole('button', { name: 'Nuevo empleado' }).click();
    await page.getByLabel('Número de empleado').fill('0088');
    await page.getByLabel('Nombre completo').fill('Laura Ventas');
    await page.getByLabel('Salario diario (MXN)').fill('520');
    await page.getByText('Más opciones del empleado', { exact: true }).click();
    await page.getByLabel('Modalidad').selectOption('FIELD_SALES');
    await page.getByRole('combobox', { name: /Sucursal base/ }).selectOption({ label: 'Matriz' });
    await page.getByRole('combobox', { name: /Horario/ }).selectOption({ label: 'Oficina' });
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Laura Ventas' })).toContainText('Vendedor en campo');

    // 2. Registrar dispositivo No fijo (ruta)
    await openSetting(page, 'Tablets');
    await page.getByLabel('Nombre').fill('Tablet Ruta Sur');
    await page.getByLabel('Modalidad').selectOption('MOBILE');
    await page.getByRole('button', { name: 'Registrar tablet' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Tablet Ruta Sur' })).toContainText('No fijo (ruta)');
    const mobileToken = await page.getByLabel('Copia el token para vincular la tablet').inputValue();

    // 3. Vincular dispositivo no fijo y checar Entrada + Inicio de comida lejos de Matriz
    await page.getByRole('link', { name: 'Abrir checador' }).click();
    await page.getByRole('button', { name: 'Tablet de sucursal' }).click();
    await page.getByLabel('Token de la tablet').fill(mobileToken);
    await page.getByRole('button', { name: 'Vincular tablet' }).click();

    await page.getByLabel('Número de empleado').fill('0088');
    await page.getByRole('button', { name: 'Entrada', exact: true }).click();
    await page.getByRole('button', { name: 'Checar con GPS' }).click();
    await expect(page.getByRole('status')).toContainText('En revisión');

    await page.getByLabel('Número de empleado').fill('0088');
    await page.getByText('Comida y visitas', { exact: true }).click();
    await page.getByRole('button', { name: 'Inicio de comida / descanso' }).click();
    await page.getByRole('button', { name: 'Checar con GPS' }).click();
    await expect(page.getByRole('status')).toContainText('Inicio de comida');

    // 4. RH abre el Panel → Checadas, filtra a Laura Ventas y visualiza el mapa de ruta del día con sus 2 pines numerados
    await page.goto('/panel');
    await page.getByRole('button', { name: 'Checadas', exact: true }).click();
    await page.getByLabel('Filtrar empleado').selectOption({ label: '0088 · Laura Ventas' });
    await page.getByRole('button', { name: 'Ver mapa de ruta' }).click();
    await expect(page.getByLabel('Mapa de ruta de checadas')).toBeVisible();
    await expect(page.getByText('Mapa de ruta (2 checadas con ubicación)')).toBeVisible();
  });
});
