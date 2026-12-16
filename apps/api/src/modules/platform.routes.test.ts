import ExcelJS from 'exceljs';
import { BANK_LAYOUT_DEFAULT, EXPORT_PRESETS } from '@relochecador/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { hashPassword } from './auth/password.js';
import { createInMemoryPlatformDeps } from '../testing/in-memory-deps.js';

const config = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'file:./data/test.sqlite',
  JWT_SECRET: 's'.repeat(40),
  LOG_LEVEL: 'silent',
});

let app: FastifyInstance;
let outboxEvents: Array<{ type: string; companyId: string }>;

beforeEach(async () => {
  const passwordHash = await hashPassword('Secreto#2026');
  const mem = createInMemoryPlatformDeps(passwordHash);
  outboxEvents = mem.outbox;
  app = await buildApp({ config, ...mem.deps });
  await app.ready();
});

afterEach(async () => {
  await app?.close();
});

async function tokenFor(email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password: 'Secreto#2026' },
  });
  return res.json().accessToken as string;
}

describe('Flujo integral: org → schedules → devices → punches → incidents → payroll → excel', () => {
  it('usa únicamente la tabla fiscal vigente de la empresa y exige datos de todos los empleados', async () => {
    const headers = { authorization: `Bearer ${await tokenFor('rh@demo.mx')}` };
    const other = { authorization: `Bearer ${await tokenFor('otra@demo.mx')}` };
    const reference = await app.inject({ method: 'GET', url: '/api/v1/payroll/fiscal/reference/2026', headers });
    expect(reference.statusCode).toBe(200);
    const tables = '/api/v1/payroll/fiscal/tables';
    const incomplete = await app.inject({ method: 'POST', url: tables, headers, payload: reference.json()[1] });
    expect(incomplete.statusCode).toBe(400);
    const first = await app.inject({
      method: 'POST', url: tables, headers,
      payload: {
        ...reference.json()[1], validTo: '2026-11-30', sbcCapUma: 25,
        overtime: { exemptionRate: 0.5, weeklyUmaCap: 5 },
        contributions: [{ code: 'TEST', base: 'SBC', days: 'WORKED', workerRate: 0.02, employerRate: 0.06 }],
      },
    });
    expect(first.statusCode).toBe(201);
    const active = await app.inject({
      method: 'POST', url: tables, headers, payload: { ...first.json().config, validTo: '2026-12-31' },
    });
    expect(active.json().version).toBe(2);
    expect((await app.inject({ method: 'GET', url: tables, headers: other })).json()).toEqual([]);
    const employees = await app.inject({ method: 'GET', url: '/api/v1/employees', headers });
    const facts = employees.json().map(({ id }: { id: string }) => ({
      employeeId: id, registeredSbc: 500, aguinaldoDays: 15, vacationDays: 12, vacationPremium: 0.25,
      integratedDailyAdditional: 0, contributionDays: { INSURED: 7, WORKED: 6, HOUSING: 7 }, stateTaxBase: 0,
      employerPaysWorkerContributions: false, withholdIsr: true, subsidy: null, qualifyingOvertime: [],
      holidayExempt: 0, perceptions: [], deductions: [],
    }));
    const preview = (employees: unknown[]) => app.inject({
      method: 'POST', url: '/api/v1/payroll/fiscal/preview', headers,
      payload: { start: '2026-11-30', end: '2026-12-06', paymentDate: '2026-12-07', frequency: 'WEEKLY', employees },
    });
    expect((await preview(facts.slice(0, 1))).statusCode).toBe(409);
    const response = await preview(facts);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ table: { version: 2 }, lines: expect.arrayContaining([
      expect.objectContaining({ employeeNumber: '0001', dailySbc: 500, workerContributions: 60, employerContributions: 180 }),
    ]) });
    const range = { start: '2026-11-30', end: '2026-12-06' };
    const close = (confirmation: string) => app.inject({
      method: 'POST', url: '/api/v1/payroll/periods/close', headers,
      payload: { ...range, frequency: 'WEEKLY', fiscal: { paymentDate: '2026-12-07', employees: facts, confirmation } },
    });
    expect((await close(response.json().confirmation)).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: '/api/v1/incidents/calculate', headers, payload: range })).statusCode).toBe(200);
    const incidents = await app.inject({
      method: 'GET', url: `/api/v1/incidents?${new URLSearchParams(range)}`, headers,
    });
    for (const { id } of incidents.json()) {
      const review = await app.inject({ method: 'PATCH', url: `/api/v1/incidents/${id}/justify`, headers, payload: { justified: false } });
      expect(review.statusCode).toBe(200);
    }
    const reviewed = await preview(facts);
    const newTable = (workerRate: number) => app.inject({
      method: 'POST', url: tables, headers, payload: {
        ...active.json().config,
        contributions: [{ code: 'TEST', base: 'SBC', days: 'WORKED', workerRate, employerRate: 0.06 }],
      },
    });
    expect((await newTable(0.03)).json().version).toBe(3);
    const stale = await close(reviewed.json().confirmation);
    expect(stale.statusCode).toBe(409);
    expect(stale.json().message).toContain('Cambió la nómina');
    const negative = await close((await preview(facts)).json().confirmation);
    expect(negative.statusCode).toBe(409);
    expect(negative.json().message).toContain('neto negativo');
    for (const { id } of incidents.json()) {
      const review = await app.inject({
        method: 'PATCH', url: `/api/v1/incidents/${id}/justify`, headers,
        payload: { justified: true, justificationNote: 'Permiso pagado confirmado' },
      });
      expect(review.statusCode).toBe(200);
    }
    const refreshed = (await preview(facts)).json();
    const bankLayout = (config: unknown) => app.inject({
      method: 'PUT', url: '/api/v1/payroll/bank-layout', headers, payload: config as typeof BANK_LAYOUT_DEFAULT,
    });
    expect((await bankLayout({ ...BANK_LAYOUT_DEFAULT, delimiter: ';', amountFormat: 'CENTS' })).statusCode).toBe(200);
    const accountingLayout = {
      name: 'Póliza de prueba', netPayableAccount: '2100-01',
      perceptions: [{ code: 'BASE_PAY', account: '6100-01' }],
      deductions: [{ code: 'ISR', account: '2100-02' }],
      contributions: [{ code: 'TEST', expenseAccount: '6100-02', payableAccount: '2100-03' }],
    };
    const saveAccounting = (config: typeof accountingLayout) => app.inject({
      method: 'PUT', url: '/api/v1/payroll/accounting-layout', headers, payload: config,
    });
    expect((await saveAccounting({ ...accountingLayout, contributions: [] })).statusCode).toBe(200);
    const missingAccount = await close(refreshed.confirmation);
    expect(missingAccount.statusCode).toBe(409);
    expect(missingAccount.json().message).toContain('Faltan cuentas contables');
    expect((await saveAccounting(accountingLayout)).json().version).toBe(2);
    const closed = await close(refreshed.confirmation);
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json()).toMatchObject({ hasFiscal: true, hasBankLayout: true, hasAccounting: true });
    expect((await newTable(0.04)).json().version).toBe(4);
    const fileUrl = `/api/v1/payroll/periods/${closed.json().id}/nomina.xlsx`;
    expect((await app.inject({ method: 'GET', url: fileUrl, headers: other })).statusCode).toBe(404);
    const file = await app.inject({ method: 'GET', url: fileUrl, headers });
    expect(file.statusCode).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.rawPayload as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map(({ name }) => name)).toEqual(['Nómina', 'Conceptos', 'Cuotas y aportaciones']);
    const summary = workbook.getWorksheet('Nómina')!;
    expect(summary.getCell('D3').value).toBe(3);
    expect(summary.getCell('I5').value).toBe(90);
    expect(summary.getCell('K5').value).toBe(refreshed.lines[0].net);
    const periodUrl = `/api/v1/payroll/periods/${closed.json().id}`;
    const outputs = await app.inject({ method: 'GET', url: `${periodUrl}/outputs`, headers });
    expect(outputs.json().bankLayoutName).toBe(BANK_LAYOUT_DEFAULT.name);
    const firstEmployee = outputs.json().employees[0];
    const receiptUrl = `${periodUrl}/recibos/${firstEmployee.employeeId}`;
    expect((await app.inject({ method: 'GET', url: receiptUrl, headers: other })).statusCode).toBe(404);
    const receipt = await app.inject({ method: 'GET', url: receiptUrl, headers });
    expect(receipt.statusCode).toBe(200);
    expect(receipt.headers['content-type']).toBe('application/pdf');
    expect(receipt.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');

    expect((await bankLayout(BANK_LAYOUT_DEFAULT)).json().version).toBe(2);
    const destinations = [
      { employeeNumber: '0001', clabe: '002000000000000011', reference: 'Nómina; diciembre' },
      { employeeNumber: '0002', clabe: '002000000000000024' },
    ];
    const bankExport = (accounts: typeof destinations, authorization = headers) => app.inject({
      method: 'POST', url: `${periodUrl}/dispersion.csv`, headers: authorization, payload: { destinations: accounts },
    });
    expect((await bankExport(destinations.slice(0, 1))).statusCode).toBe(400);
    expect((await bankExport([{ ...destinations[0]!, clabe: '002000000000000010' }, destinations[1]!])).statusCode).toBe(400);
    expect((await bankExport(destinations, other)).statusCode).toBe(404);
    const csv = await bankExport(destinations);
    expect(csv.statusCode, csv.body).toBe(200);
    expect(csv.headers['cache-control']).toBe('no-store');
    expect(csv.body.split('\r\n')[0]).toBe('CLABE;Importe;Empleado;Referencia');
    expect(csv.body.split('\r\n')[1]).toBe(`002000000000000011;${Math.round(firstEmployee.net * 100)};0001;"Nómina; diciembre"`);

    expect((await saveAccounting({ ...accountingLayout, netPayableAccount: '2100-99' })).json().version).toBe(3);
    const journalUrl = `${periodUrl}/poliza.xlsx`;
    expect((await app.inject({ method: 'GET', url: journalUrl, headers: other })).statusCode).toBe(404);
    const journal = await app.inject({ method: 'GET', url: journalUrl, headers });
    expect(journal.statusCode).toBe(200);
    const journalBook = new ExcelJS.Workbook();
    await journalBook.xlsx.load(journal.rawPayload as unknown as ExcelJS.Buffer);
    const journalSummary = journalBook.getWorksheet('Póliza')!;
    expect(journalSummary.getCell('F3').value).toBe(2);
    const totals: Record<string, [number, number]> = {};
    journalSummary.eachRow((row, index) => {
      if (index > 5) totals[String(row.getCell(1).value)] = [Number(row.getCell(2).value), Number(row.getCell(3).value)];
    });
    expect(totals['2100-99']).toBeUndefined();
    expect(totals['2100-01']?.[1]).toBeCloseTo(refreshed.lines.reduce((sum: number, line: { net: number }) => sum + line.net, 0), 2);
    expect(totals['2100-03']?.[1]).toBe(540);
    expect(totals.Total?.[0]).toBe(totals.Total?.[1]);
    expect(totals.Diferencia?.[0]).toBe(0);
  });
  it.each(['CONTPAQI', 'NOI'] as const)('exporta %s con la versión validada al cerrar', async (target) => {
    const headers = { authorization: `Bearer ${await tokenFor('rh@demo.mx')}` };
    const foreign = { authorization: `Bearer ${await tokenFor('otra@demo.mx')}` };
    const settingsUrl = '/api/v1/company/settings';
    const templateUrl = `/api/v1/payroll/export-templates/${target}`;
    const chooseMode = () => app.inject({ method: 'PATCH', url: settingsUrl, headers, payload: { payrollOutputMode: target } });
    expect((await chooseMode()).statusCode).toBe(409);
    const config = { ...EXPORT_PRESETS[target], concepts: { ABSENCE: 'F001', SEVENTH_DAY: 'D001' } };
    const book = new ExcelJS.Workbook();
    book.addWorksheet(config.sheetName).addRow(config.columns.map(({ header }) => header));
    const sample = Buffer.from(await book.xlsx.writeBuffer()).toString('base64');
    const save = (value: typeof config) => app.inject({ method: 'PUT', url: templateUrl, headers, payload: { config: value, sample } });
    expect((await save({ ...config, sheetName: 'Hoja incorrecta' })).statusCode).toBe(400);
    const template = await save(config);
    expect(template.statusCode).toBe(200);
    expect(template.json()).toMatchObject({ version: 1, target });
    expect((await app.inject({ method: 'GET', url: templateUrl, headers: foreign })).json()).toBeNull();
    expect((await chooseMode()).statusCode).toBe(200);

    const range = { start: '2026-11-30', end: '2026-12-06' };
    const close = () => app.inject({ method: 'POST', url: '/api/v1/payroll/periods/close', headers, payload: { ...range, frequency: 'WEEKLY' } });
    expect((await app.inject({ method: 'POST', url: '/api/v1/incidents/calculate', headers, payload: range })).statusCode).toBe(200);
    const list = await app.inject({ method: 'GET', url: `/api/v1/incidents?${new URLSearchParams(range)}`, headers });
    for (const { id } of list.json()) {
      expect((await app.inject({ method: 'PATCH', url: `/api/v1/incidents/${id}/justify`, headers, payload: { justified: false } })).statusCode).toBe(200);
    }
    const result = await close();
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().outputMode).toBe(target);
    expect((await save({ ...config, concepts: { ...config.concepts, ABSENCE: 'F002' } })).json().version).toBe(2);
    const url = `/api/v1/payroll/periods/${result.json().id}/movimientos.xlsx`;
    expect((await app.inject({ method: 'GET', url, headers: foreign })).statusCode).toBe(404);
    const report = await app.inject({ method: 'GET', url, headers });
    expect(report.statusCode).toBe(200);
    const exported = new ExcelJS.Workbook();
    await exported.xlsx.load(report.rawPayload as unknown as ExcelJS.Buffer);
    const sheet = exported.getWorksheet(config.sheetName)!;
    expect(sheet.getCell('A2').value).toBe('0001');
    expect(sheet.getCell('B2').value).toBe('F001');
  });
  it('congela el periodo revisado, conserva su Excel y exige reapertura para modificar incidencias', async () => {
    const headers = { authorization: `Bearer ${await tokenFor('rh@demo.mx')}` };
    const other = { authorization: `Bearer ${await tokenFor('otra@demo.mx')}` };
    const range = { start: '2026-11-30', end: '2026-12-06' };
    const search = new URLSearchParams(range).toString();
    const close = () => app.inject({
      method: 'POST', url: '/api/v1/payroll/periods/close', headers, payload: { ...range, frequency: 'WEEKLY' },
    });
    expect((await close()).statusCode).toBe(409);
    const generated = await app.inject({ method: 'POST', url: '/api/v1/incidents/calculate', headers, payload: range });
    expect(generated.statusCode).toBe(200);
    const listed = await app.inject({ method: 'GET', url: `/api/v1/incidents?${search}`, headers });
    const incidents = listed.json() as { id: string }[];
    expect(incidents.length).toBeGreaterThan(0);
    const preview = await app.inject({ method: 'GET', url: `/api/v1/payroll/preview?${search}&frequency=WEEKLY`, headers });
    expect(preview.json().pendingIncidentCount).toBe(incidents.length);
    const justify = (id: string, justified: boolean) => app.inject({
      method: 'PATCH', url: `/api/v1/incidents/${id}/justify`, headers,
      payload: justified ? { justified, justificationNote: 'Permiso aprobado' } : { justified },
    });
    for (const incident of incidents) expect((await justify(incident.id, false)).statusCode).toBe(200);

    const closed = await close();
    expect(closed.statusCode).toBe(200);
    expect(closed.json()).toMatchObject({ status: 'CLOSED', ruleSetVersion: 1 });
    const id = closed.json().id as string;
    const url = `/api/v1/payroll/periods/${id}/prenomina.xlsx`;
    expect((await close()).statusCode).toBe(409);
    expect((await justify(incidents[0]!.id, true)).statusCode).toBe(409);
    expect((await app.inject({ method: 'GET', url, headers: other })).statusCode).toBe(404);
    const change = await app.inject({
      method: 'PUT', url: '/api/v1/payroll/rules', headers, payload: { latesPerAbsence: 5 },
    });
    expect(change.json().version).toBe(2);
    const file = await app.inject({ method: 'GET', url, headers });
    expect(file.statusCode).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.rawPayload as unknown as ExcelJS.Buffer);
    const rules = workbook.getWorksheet('Reglas');
    const rows: Record<string, ExcelJS.CellValue> = {};
    rules?.eachRow((row) => { rows[String(row.getCell(1).value)] = row.getCell(2).value; });
    expect(rows.version).toBe(1);
    expect(rows.latesPerAbsence).toBe(3);
    expect(outboxEvents.some(({ type }) => type === 'payroll.closed')).toBe(true);

    // Archivo de texto para CONTPAQi (Interfaz → Reloj checador).
    const txtUrl = `/api/v1/payroll/periods/${id}/contpaqi-reloj.txt`;
    const described = (description: string) => ({ description, value: 'quantity' as const });
    const txtSettings = { employeePrefix: 'E', movementPrefix: 'M', year: '2026', periodType: 'Semanal', periodNumber: '49',
      dateFormat: 'DD/MM/YYYY', decimalSeparator: '.', decimals: 2,
      concepts: { ABSENCE: described('Faltas'), LATE_CONVERSION: described('Faltas'), SEVENTH_DAY: described('Septimo dia'),
        EARLY_LEAVE: described('Salida anticipada'), OVERTIME_DOUBLE: described('Horas extra dobles'),
        OVERTIME_TRIPLE: described('Horas extra triples'), HOLIDAY: described('Festivo trabajado') } };
    expect((await app.inject({ method: 'POST', url: txtUrl, headers: other, payload: txtSettings })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: txtUrl, headers, payload: { ...txtSettings, year: '26' } })).statusCode).toBe(400);
    const txt = await app.inject({ method: 'POST', url: txtUrl, headers, payload: txtSettings });
    expect(txt.statusCode, txt.body).toBe(200);
    expect(txt.headers['content-disposition']).toContain('contpaqi_reloj_2026-11-30_2026-12-06.txt');
    const txtLines = txt.body.split('\r\n').filter(Boolean);
    expect(txtLines.length).toBeGreaterThan(1);
    expect(txtLines.every((line) => line.length === 17 || line.length === 122)).toBe(true);

    const reopen = await app.inject({
      method: 'POST', url: `/api/v1/payroll/periods/${id}/reopen`, headers, payload: { reason: 'Corregir una falta' },
    });
    expect(reopen.json().status).toBe('OPEN');
    expect((await app.inject({ method: 'GET', url, headers })).statusCode).toBe(404);
    expect((await justify(incidents[0]!.id, true)).statusCode).toBe(200);
    expect((await close()).json()).toMatchObject({ id, status: 'CLOSED', ruleSetVersion: 2 });
  });
  it('activa acceso móvil, obliga a cambiar la contraseña y revoca la sesión al restablecerla', async () => {
    const headers = (accessToken: string) => ({ authorization: `Bearer ${accessToken}` });
    const hr = headers(await tokenFor('rh@demo.mx'));
    const foreignHr = headers(await tokenFor('otra@demo.mx'));
    const employees = await app.inject({ method: 'GET', url: '/api/v1/employees', headers: hr });
    expect(employees.statusCode).toBe(200);
    const employee = employees.json().find((row: { number: string }) => row.number === '0002');
    const url = `/api/v1/employees/${employee.id}/mobile-account`;
    const email = 'luis@demo.mx';
    const issue = (reissue: boolean, authorization = hr) =>
      app.inject({ method: 'POST', url, headers: authorization, payload: { email, reissue } });
    const login = (password: string) => app.inject({
      method: 'POST', url: '/api/v1/auth/login', payload: { email, password },
    });
    const punch = (token: string) => app.inject({
      method: 'POST', url: '/api/v1/punches', headers: headers(token),
      payload: { type: 'IN', lat: 19.432608, lng: -99.133209, accuracy: 10 },
    });

    const empty = await app.inject({ method: 'GET', url, headers: hr });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toBeNull();
    expect((await issue(false, foreignHr)).statusCode).toBe(404);
    const issued = await issue(false);
    expect(issued.statusCode).toBe(200);
    expect(issued.headers['cache-control']).toBe('no-store');
    const temporary = issued.json().temporaryPassword as string;
    expect(temporary).toHaveLength(24);
    const status = await app.inject({ method: 'GET', url, headers: hr });
    expect(status.json()).toMatchObject({ email, temporaryPasswordExpiresAt: expect.any(String) });
    expect(status.body).not.toContain(temporary);

    const first = await login(temporary);
    expect(first.statusCode).toBe(200);
    expect(first.json().user.passwordChangeRequired).toBe(true);
    const oldToken = first.json().accessToken as string;
    expect((await punch(oldToken)).statusCode).toBe(403);
    const newPassword = 'Nueva contraseña de prueba';
    const changed = await app.inject({
      method: 'POST', url: '/api/v1/auth/password', headers: headers(oldToken),
      payload: { currentPassword: temporary, newPassword },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().user.passwordChangeRequired).toBeUndefined();
    const newToken = changed.json().accessToken as string;
    expect((await punch(oldToken)).statusCode).toBe(401);
    expect((await login(temporary)).statusCode).toBe(401);
    expect((await punch(newToken)).statusCode).toBe(201);

    expect((await issue(true)).statusCode).toBe(200);
    expect((await punch(newToken)).statusCode).toBe(401);
    expect((await login(newPassword)).statusCode).toBe(401);
  });
  it('CRUD de sucursales, horarios y empleados emite eventos al outbox y aísla por empresa', async () => {
    const hrToken = await tokenFor('rh@demo.mx');
    const auth = { authorization: `Bearer ${hrToken}` };

    // Crear sucursal con geocerca
    const bRes = await app.inject({
      method: 'POST',
      url: '/api/v1/branches',
      headers: auth,
      payload: { name: 'Sucursal Centro', lat: 19.432608, lng: -99.133209, radiusMeters: 120, maxAccuracyMeters: 80 },
    });
    expect(bRes.statusCode).toBe(201);
    const branch = bRes.json();
    const otherToken = await tokenFor('otra@demo.mx');
    const otherBranches = await app.inject({
      method: 'GET', url: '/api/v1/branches', headers: { authorization: `Bearer ${otherToken}` },
    });
    expect(otherBranches.statusCode).toBe(200);
    expect(otherBranches.json()).toEqual([]);

    // Crear horario L-V
    const days = [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
      weekday === 0 || weekday === 6
        ? { weekday, inTime: null, outTime: null, breakMin: 0, isRestDay: true }
        : { weekday, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false },
    );
    const sRes = await app.inject({
      method: 'POST',
      url: '/api/v1/schedules',
      headers: auth,
      payload: { name: 'Turno Base', days },
    });
    expect(sRes.statusCode).toBe(201);
    const schedule = sRes.json();

    const scheduleUrl = `/api/v1/schedules/${schedule.id}`;
    const renamed = { name: 'Turno ajustado', days: days.map((day) => day.weekday === 1 ? { ...day, inTime: '08:00' } : day) };
    const crossCompany = await app.inject({
      method: 'PUT', url: scheduleUrl, headers: { authorization: `Bearer ${otherToken}` }, payload: renamed,
    });
    expect(crossCompany.statusCode).toBe(404);
    const updatedSchedule = await app.inject({ method: 'PUT', url: scheduleUrl, headers: auth, payload: renamed });
    expect(updatedSchedule.statusCode).toBe(200);
    expect(updatedSchedule.json()).toMatchObject({ name: renamed.name, days: expect.arrayContaining([expect.objectContaining({ weekday: 1, inTime: '08:00' })]) });

    const holidayUrl = '/api/v1/holidays/2026-12-25';
    const holiday = await app.inject({ method: 'PUT', url: holidayUrl, headers: auth, payload: { name: 'Festivo de prueba' } });
    expect(holiday.statusCode).toBe(200);
    expect(holiday.json().date).toBe('2026-12-25');
    const holidays = await app.inject({ method: 'GET', url: '/api/v1/holidays', headers: auth });
    expect(holidays.json()).toEqual([holiday.json()]);
    const foreignHoliday = await app.inject({
      method: 'DELETE', url: holidayUrl, headers: { authorization: `Bearer ${otherToken}` },
    });
    expect(foreignHoliday.statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: holidayUrl, headers: auth })).statusCode).toBe(204);

    // Crear empleado
    const eRes = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: auth,
      payload: {
        number: '0100',
        name: 'Pedro Infante',
        dailySalary: 600,
        branchId: branch.id,
        scheduleId: schedule.id,
      },
    });
    expect(eRes.statusCode).toBe(201);

    expect(outboxEvents.map((e) => e.type)).toEqual(
      expect.arrayContaining(['schedule.changed', 'employee.created']),
    );

    const settingsUrl = '/api/v1/company/settings';
    const previousSettings = await app.inject({ method: 'GET', url: settingsUrl, headers: auth });
    expect(previousSettings.json().defaultPayFrequency).toBe('WEEKLY');
    const savedSettings = await app.inject({
      method: 'PATCH', url: settingsUrl, headers: auth, payload: { defaultPayFrequency: 'BIWEEKLY' },
    });
    expect(savedSettings.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: settingsUrl, headers: auth })).json().defaultPayFrequency).toBe('BIWEEKLY');
  });

  it('importa empleados desde el CSV de CONTPAQi: vista previa, creación, existentes y errores', async () => {
    const auth = { authorization: `Bearer ${await tokenFor('rh@demo.mx')}` };
    const branch = (await app.inject({ method: 'POST', url: '/api/v1/branches', headers: auth,
      payload: { name: 'Sucursal Importación', lat: 19.4, lng: -99.1, radiusMeters: 100, maxAccuracyMeters: 80 } })).json();
    const csv = 'Código;Nombre;Sueldo diario\nIMP1;Ana Ruiz;500\nIMP2;Beto Díaz;\nIMP1;Repetida;300\n;Sin clave;100\n';
    const send = (apply: boolean, extra: object = {}, name = 'lista.csv') => app.inject({ method: 'POST', url: '/api/v1/employees/import', headers: auth,
      payload: { fileName: name, file: Buffer.from(csv, 'utf8').toString('base64'), branchId: branch.id, apply, ...extra } });
    const preview = await send(false);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json()).toMatchObject({ applied: false, created: 0 });
    expect(preview.json().rows.map((row: { number: string; status: string }) => `${row.number}:${row.status}`)).toEqual(['IMP1:NEW', 'IMP2:ERROR', 'IMP1:ERROR', ':ERROR']);
    const before = (await app.inject({ method: 'GET', url: '/api/v1/employees', headers: auth })).json().length;
    const applied = await send(true, { defaultSalary: 400 });
    expect(applied.json()).toMatchObject({ applied: true, created: 2 });
    const after = (await app.inject({ method: 'GET', url: '/api/v1/employees', headers: auth })).json();
    expect(after.length).toBe(before + 2);
    expect(after.find((row: { number: string }) => row.number === 'IMP2')).toMatchObject({ name: 'Beto Díaz', dailySalary: 400 });
    const again = await send(true, { defaultSalary: 400 });
    expect(again.json().rows.filter((row: { status: string }) => row.status === 'EXISTS')).toHaveLength(2);
    expect(again.json().created).toBe(0);
    expect((await send(false, {}, 'lista.pdf')).statusCode).toBe(400);
    const foreign = { authorization: `Bearer ${await tokenFor('otra@demo.mx')}` };
    const stolen = await app.inject({ method: 'POST', url: '/api/v1/employees/import', headers: foreign,
      payload: { fileName: 'a.csv', file: Buffer.from(csv).toString('base64'), branchId: branch.id, apply: true } });
    expect(stolen.statusCode).toBe(400);
  });

  it('valida checada 1:1 de empleado y checada en modo tablet con geocerca y antiduplicados', async () => {
    const hrToken = await tokenFor('rh@demo.mx');
    const empToken = await tokenFor('ana@demo.mx');

    // Checada válida de Ana dentro de sucursal Matriz (19.432608, -99.133209)
    const okPunch = await app.inject({
      method: 'POST',
      url: '/api/v1/punches',
      headers: { authorization: `Bearer ${empToken}` },
      payload: { type: 'IN', lat: 19.43265, lng: -99.13321, accuracy: 15 },
    });
    expect(okPunch.statusCode).toBe(201);
    expect(okPunch.json()).toMatchObject({ status: 'REVIEW', reason: 'BIOMETRY_PENDING' });

    // Duplicada inmediata (< 2 min) → REJECTED
    const dupPunch = await app.inject({
      method: 'POST',
      url: '/api/v1/punches',
      headers: { authorization: `Bearer ${empToken}` },
      payload: { type: 'IN', lat: 19.43265, lng: -99.13321, accuracy: 15 },
    });
    expect(dupPunch.statusCode).toBe(201);
    expect(dupPunch.json()).toMatchObject({ status: 'REJECTED', reason: 'DUPLICATE_PUNCH' });

    // Registrar tablet en sucursal Matriz y checar salida con x-device-token + employeeNumber
    const branches = (
      await app.inject({ method: 'GET', url: '/api/v1/branches', headers: { authorization: `Bearer ${hrToken}` } })
    ).json();
    const devRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: `Bearer ${hrToken}` },
      payload: { branchId: branches.find((branch: { name: string }) => branch.name === 'Matriz').id, name: 'Tablet Entrada' },
    });
    expect(devRes.statusCode).toBe(201);
    const { token: deviceToken, device } = devRes.json();

    const tabletPunch = await app.inject({
      method: 'POST',
      url: '/api/v1/punches',
      headers: { 'x-device-token': deviceToken },
      payload: { type: 'OUT', employeeNumber: '0001', lat: 19.43261, lng: -99.1332, accuracy: 12 },
    });
    expect(tabletPunch.statusCode).toBe(201);
    expect(tabletPunch.json()).toMatchObject({ status: 'REVIEW', deviceId: device.id });

    const url = `/api/v1/punches/${tabletPunch.json().id}/review`;
    const payload = { status: 'OK', note: 'Confirmada en la sucursal' };
    const unauthorized = await app.inject({ method: 'PATCH', url, headers: { authorization: `Bearer ${empToken}` }, payload });
    expect(unauthorized.statusCode).toBe(403);
    const otherToken = await tokenFor('otra@demo.mx');
    const other = await app.inject({ method: 'PATCH', url, headers: { authorization: `Bearer ${otherToken}` }, payload });
    expect(other.statusCode).toBe(404);
    const reviewed = await app.inject({ method: 'PATCH', url, headers: { authorization: `Bearer ${hrToken}` }, payload });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json()).toMatchObject({ status: 'OK', reason: null });

    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date(reviewed.json().at));
    const range = `start=${date}&end=${date}`;
    const headers = { authorization: `Bearer ${hrToken}` };
    const listed = await app.inject({ method: 'GET', url: `/api/v1/punches?${range}`, headers });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual(expect.arrayContaining([expect.objectContaining({ id: reviewed.json().id, status: 'OK' })]));
    const excel = await app.inject({ method: 'GET', url: `/api/v1/reports/checadas.xlsx?${range}`, headers });
    expect(excel.statusCode).toBe(200);
    expect(excel.headers['content-disposition']).toContain('attachment;');
    expect(excel.rawPayload.subarray(0, 2).toString()).toBe('PK');
  });

  it('versiona reglas de nómina, calcula/justifica incidencias y descarga Excel de prenómina', async () => {
    const hrToken = await tokenFor('rh@demo.mx');
    const auth = { authorization: `Bearer ${hrToken}` };

    // Actualizar reglas crea versión 2
    const ruleRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/payroll/rules',
      headers: auth,
      payload: { toleranceMin: 5, lateFromMin: 6, severeLateMin: 25, latesPerAbsence: 3 },
    });
    expect(ruleRes.statusCode).toBe(200);
    expect(ruleRes.json().version).toBe(2);
    const partial = await app.inject({
      method: 'PUT', url: '/api/v1/payroll/rules', headers: auth, payload: { latesPerAbsence: 5 },
    });
    expect(partial.statusCode).toBe(200);
    expect(partial.json()).toMatchObject({ version: 3, toleranceMin: 5, lateFromMin: 6, severeLateMin: 25, latesPerAbsence: 5 });

    // Calcular incidencias de un día laboral sin checadas (lunes 2026-12-07) → genera ABSENCE para Ana
    const calcRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents/calculate',
      headers: auth,
      payload: { start: '2026-12-07', end: '2026-12-07' },
    });
    expect(calcRes.statusCode).toBe(200);
    expect(calcRes.json().generated).toBeGreaterThanOrEqual(1);

    const incs = (
      await app.inject({ method: 'GET', url: '/api/v1/incidents?start=2026-12-07&end=2026-12-07', headers: auth })
    ).json();
    expect(incs.length).toBeGreaterThanOrEqual(1);

    // Justificar la falta y comprobar que la prenómina refleja 0 faltas efectivas
    const justRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/incidents/${incs[0].id}/justify`,
      headers: auth,
      payload: { justified: true, justificationNote: 'Incapacidad IMSS' },
    });
    expect(justRes.statusCode).toBe(200);
    expect(justRes.json().justified).toBe(true);

    const preview = (
      await app.inject({ method: 'GET', url: '/api/v1/payroll/preview?start=2026-12-07&end=2026-12-07', headers: auth })
    ).json();
    expect(preview.lines[0].effectiveAbsences).toBe(0);

    // Descargar Excel de prenómina
    const xlsxRes = await app.inject({
      method: 'GET',
      url: '/api/v1/reports/prenomina.xlsx?start=2026-12-07&end=2026-12-07',
      headers: auth,
    });
    expect(xlsxRes.statusCode).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(xlsxRes.rawPayload.byteLength).toBeGreaterThan(2000);
  });

  it('persiste empleados nuevos, edición de sucursales/empleados y listado/revocación de tablets en memoria', async () => {
    const hrToken = await tokenFor('rh@demo.mx');
    const auth = { authorization: `Bearer ${hrToken}` };

    const branches = (await app.inject({ method: 'GET', url: '/api/v1/branches', headers: auth })).json();
    const schedules = (await app.inject({ method: 'GET', url: '/api/v1/schedules', headers: auth })).json();

    const patchedBranch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/branches/${branches[0].id}`,
      headers: auth,
      payload: { radiusMeters: 150 },
    });
    expect(patchedBranch.statusCode).toBe(200);
    expect(patchedBranch.json().radiusMeters).toBe(150);

    const createdEmp = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: auth,
      payload: {
        number: '0099',
        name: 'Sofía Mendoza',
        dailySalary: 550,
        branchId: branches[0].id,
        scheduleId: schedules[0].id,
      },
    });
    expect(createdEmp.statusCode).toBe(201);
    const empId = createdEmp.json().id as string;

    const allEmps = (await app.inject({ method: 'GET', url: '/api/v1/employees', headers: auth })).json();
    expect(allEmps.some((e: { id: string }) => e.id === empId)).toBe(true);

    const updatedEmp = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/${empId}`,
      headers: auth,
      payload: { dailySalary: 580 },
    });
    expect(updatedEmp.statusCode).toBe(200);
    expect(updatedEmp.json().dailySalary).toBe(580);

    const issued = await app.inject({
      method: 'POST',
      url: `/api/v1/employees/${empId}/mobile-account`,
      headers: auth,
      payload: { email: 'sofia@demo.mx', reissue: false },
    });
    expect(issued.statusCode).toBe(200);

    const dev = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/devices',
        headers: auth,
        payload: { branchId: branches[0].id, name: 'Kiosco Recepción' },
      })
    ).json();

    const listedDevs = (await app.inject({ method: 'GET', url: '/api/v1/devices', headers: auth })).json();
    expect(listedDevs.some((d: { id: string }) => d.id === dev.device.id)).toBe(true);

    const revoked = await app.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${dev.device.id}`,
      headers: auth,
    });
    expect(revoked.statusCode).toBe(204);
  });

  it('soporta dispositivos MOBILE, vendedores FIELD_SALES, visitas a clientes y reglas de comida', async () => {
    const hrToken = await tokenFor('rh@demo.mx');
    const auth = { authorization: `Bearer ${hrToken}` };

    const settingsRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/company/settings',
      headers: auth,
      payload: { optionalModules: { fieldVisits: true, offlineQueue: true, flexibleSchedules: true } },
    });
    expect(settingsRes.statusCode).toBe(200);
    expect(settingsRes.json().optionalModules).toMatchObject({ fieldVisits: true, offlineQueue: true, flexibleSchedules: true });

    const branches = (await app.inject({ method: 'GET', url: '/api/v1/branches', headers: auth })).json();
    const schedules = (await app.inject({ method: 'GET', url: '/api/v1/schedules', headers: auth })).json();

    const seller = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: auth,
      payload: {
        number: '0077',
        name: 'Vendedor Ruta',
        dailySalary: 500,
        branchId: branches[0].id,
        scheduleId: schedules[0].id,
        workMode: 'FIELD_SALES',
      },
    });
    expect(seller.statusCode).toBe(201);
    expect(seller.json().workMode).toBe('FIELD_SALES');

    const siteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/client-sites',
      headers: auth,
      payload: { name: 'Cliente Sur', lat: 19.3, lng: -99.18, radiusMeters: 150 },
    });
    expect(siteRes.statusCode).toBe(201);
    const siteId = siteRes.json().id as string;

    // Dispositivo MOBILE sin sucursal fija
    const mobileDev = await app.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: auth,
      payload: { name: 'Tablet Ruta', locationMode: 'MOBILE' },
    });
    expect(mobileDev.statusCode).toBe(201);
    expect(mobileDev.json().device.locationMode).toBe('MOBILE');
    expect(mobileDev.json().device.branchId).toBeNull();
    const mobileToken = mobileDev.json().token as string;

    // Checada lejos de Matriz -> permitida por FIELD_SALES + dispositivo MOBILE
    const farPunch = await app.inject({
      method: 'POST',
      url: '/api/v1/punches',
      headers: { 'x-device-token': mobileToken },
      payload: { type: 'IN', employeeNumber: '0077', lat: 19.3, lng: -99.18, accuracy: 15 },
    });
    expect(farPunch.statusCode).toBe(201);
    expect(farPunch.json().status).toBe('REVIEW');

    // Visita fuera del radio del cliente -> REJECTED
    const badVisit = await app.inject({
      method: 'POST',
      url: '/api/v1/punches',
      headers: { 'x-device-token': mobileToken },
      payload: {
        type: 'VISIT_IN',
        employeeNumber: '0077',
        clientSiteId: siteId,
        lat: 19.32,
        lng: -99.18,
        accuracy: 15,
      },
    });
    expect(badVisit.statusCode).toBe(201);
    expect(badVisit.json()).toMatchObject({ status: 'REJECTED', reason: 'OUTSIDE_CLIENT_GEOFENCE' });

    // Reglas de comida
    const rulesRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/payroll/rules',
      headers: auth,
      payload: { requireBreakPunches: true, breakToleranceMin: 15, breakExceededMode: 'PROPORTIONAL' },
    });
    expect(rulesRes.statusCode).toBe(200);
    expect(rulesRes.json()).toMatchObject({ requireBreakPunches: true, breakToleranceMin: 15, breakExceededMode: 'PROPORTIONAL' });
  });
});
