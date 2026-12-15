import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildContpaqiClockDraft } from '../modules/reports/contpaqi-clock-draft.js';

// Todos los datos y marcadores son ficticios; este archivo no se debe importar para pagar nómina.
const output = process.argv[2];
if (!output) throw new Error('Indica la ruta de salida para el ejemplo ficticio');
const demo = buildContpaqiClockDraft({ employeePrefix: 'E', movementPrefix: 'M', employees: [
  { employeeCode: '000000001', movements: [
    { incidenceDescription: 'Falta injustificada', value: '1.00', date: '16/01/2026', year: '2026', periodType: 'Semanal', periodNumber: '2' },
    { incidenceDescription: 'Retardo', value: '30.00', date: '17/01/2026', year: '2026', periodType: 'Semanal', periodNumber: '2' },
  ] },
  { employeeCode: '000000002', movements: [
    { incidenceDescription: 'Retardo', value: '15.00', date: '18/01/2026', year: '2026', periodType: 'Semanal', periodNumber: '2' },
  ] },
] });
await writeFile(resolve(output), demo, { flag: 'wx' });
console.log('Ejemplo ficticio creado; no importar a nómina real.');
