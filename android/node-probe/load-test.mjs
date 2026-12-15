// Mediciones del servidor de prueba. Solo datos ficticios.
// Uso: node load-test.mjs <setup|send|reports> <url> <archivo-de-estado> [archivo-con-contraseña]
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [step, base, stateFile, passwordFile] = process.argv.slice(2);
const state = step === 'setup' ? { password: readFileSync(passwordFile, 'utf8').trim() } : JSON.parse(readFileSync(stateFile, 'utf8'));
let session = '';

async function call(method, path, { body, headers = {} } = {}) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { ...(session && { authorization: `Bearer ${session}` }), ...(body && { 'content-type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const data = Buffer.from(await response.arrayBuffer());
  return { status: response.status, data, json: () => JSON.parse(data.toString()) };
}

async function must(method, path, options) {
  const response = await call(method, path, options);
  if (response.status >= 300) throw new Error(`${method} ${path} → ${response.status} ${response.data.toString().slice(0, 300)}`);
  return response;
}

async function login() {
  const response = await must('POST', '/auth/login', { body: { email: 'admin@prueba.mx', password: state.password } });
  session = response.json().accessToken;
}

// 2026-12-07 a 2026-12-13: semana completa ya terminada.
const week = { start: '2026-12-07', end: '2026-12-13' };

if (step === 'setup') {
  await login();
  const branch = (await must('POST', '/branches', { body: { name: 'Matriz de prueba', lat: 19.4326, lng: -99.1332 } })).json();
  state.employees = [];
  for (let n = 1; n <= 100; n++) {
    const body = { number: String(n).padStart(4, '0'), name: `Persona de prueba ${n}`, dailySalary: 400, branchId: branch.id };
    state.employees.push((await must('POST', '/employees', { body })).json().id);
  }
  state.devices = [];
  for (let n = 1; n <= 10; n++) {
    const body = { name: `Simulado ${n}`, locationMode: 'MOBILE' };
    state.devices.push((await must('POST', '/devices', { body })).json().token);
  }
  // 500 checadas fijas: reenviarlas prueba que no se dupliquen.
  const from = Date.now() - 60 * 60_000;
  state.punches = Array.from({ length: 500 }, (_, i) => ({
    offlineId: randomUUID(),
    employeeId: state.employees[i % 100],
    type: Math.floor(i / 100) % 2 ? 'OUT' : 'IN',
    capturedAt: new Date(from + i * 1000).toISOString(),
    location: { lat: 19.4326, lng: -99.1332, accuracy: 10 },
  }));
  writeFileSync(stateFile, JSON.stringify(state));
  console.log('Listo: 1 sucursal, 100 empleados, 10 aparatos y 500 checadas por enviar.');
}

if (step === 'send') {
  const times = [];
  const results = {};
  const confirmed = [];
  let next = 0;
  const run = Math.floor(Math.random() * 250);
  await Promise.all(
    state.devices.map(async (token, device) => {
      // Cada aparato real tiene su propia dirección; sin esto los diez compartirían el límite.
      const headers = { 'x-device-token': token, 'x-forwarded-for': `10.20.${run}.${device + 1}` };
      // El mismo aparato envía siempre las mismas checadas, también en los reenvíos.
      for (let i = device; i < state.punches.length; i += state.devices.length) {
        const started = performance.now();
        let key;
        try {
          const response = await call('POST', '/punches/offline-local', { body: state.punches[i], headers });
          key = String(response.status);
          if (response.status < 300) {
            times.push(performance.now() - started);
            confirmed.push(state.punches[i].offlineId);
          }
        } catch {
          key = 'sin-respuesta';
        }
        results[key] = (results[key] ?? 0) + 1;
        next++;
        if (next % 50 === 0) console.log(`enviadas ${next}`);
      }
    }),
  );
  times.sort((a, b) => a - b);
  const at = (p) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * p))] ?? NaN);
  writeFileSync(`${stateFile}.confirmed`, JSON.stringify(confirmed));
  console.log(JSON.stringify({ respuestas: results, confirmadas: confirmed.length, p50ms: at(0.5), p95ms: at(0.95), maxms: at(1) }));
}

if (step === 'reports') {
  await login();
  // La nómina exige horario. Puros descansos: así no se generan faltas que habría que justificar.
  const days = Array.from({ length: 7 }, (_, weekday) => ({ weekday, inTime: null, outTime: null, isRestDay: true }));
  const schedule = (await must('POST', '/schedules', { body: { name: `Prueba ${Date.now()}`, days } })).json();
  for (const id of state.employees) await must('PATCH', `/employees/${id}`, { body: { scheduleId: schedule.id } });

  const timed = async (name, path, file) => {
    const started = performance.now();
    const { data } = await must('GET', path);
    writeFileSync(file, data);
    console.log(`${name}: ${((performance.now() - started) / 1000).toFixed(1)} s, ${data.length} bytes → ${file}`);
  };
  await timed('prenómina Excel', `/reports/prenomina.xlsx?start=${week.start}&end=${week.end}`, `${stateFile}.xlsx`);

  const reference = (await must('GET', '/payroll/fiscal/reference/2026')).json()[1];
  // Cuotas y exenciones sintéticas: sirven para generar el recibo, no son valores legales.
  await must('POST', '/payroll/fiscal/tables', {
    body: {
      ...reference,
      label: 'Prueba de la tablet',
      sbcCapUma: 25,
      overtime: { exemptionRate: 0.5, weeklyUmaCap: 5 },
      contributions: [{ code: 'SOCIAL', base: 'SBC', days: 'WORKED', excessUma: 0, workerRate: 0.02, employerRate: 0.06, employerBands: [] }],
    },
  });
  const paymentDate = '2026-12-14';
  const employees = state.employees.map((employeeId) => ({
    employeeId, aguinaldoDays: 15, vacationDays: 12, vacationPremium: 0.25, integratedDailyAdditional: 0,
    contributionDays: { INSURED: 7, WORKED: 7, HOUSING: 7 }, stateTaxBase: 2800, employerPaysWorkerContributions: false,
    withholdIsr: true, subsidy: null, qualifyingOvertime: [], holidayExempt: 0, perceptions: [], deductions: [],
  }));
  const range = { ...week, frequency: 'WEEKLY' };
  const started = performance.now();
  const preview = (await must('POST', '/payroll/fiscal/preview', { body: { ...range, paymentDate, employees } })).json();
  const period = (await must('POST', '/payroll/periods/close', {
    body: { ...range, fiscal: { paymentDate, employees, confirmation: preview.confirmation } },
  })).json();
  console.log(`cálculo y cierre de 100 empleados: ${((performance.now() - started) / 1000).toFixed(1)} s`);
  await timed('recibo PDF', `/payroll/periods/${period.id}/recibos/${state.employees[0]}`, `${stateFile}.pdf`);
  await timed('nómina Excel', `/payroll/periods/${period.id}/nomina.xlsx`, `${stateFile}.nomina.xlsx`);
}
