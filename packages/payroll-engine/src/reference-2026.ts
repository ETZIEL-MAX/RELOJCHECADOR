import type { FiscalConfig } from '@relochecador/shared';

const tariff = (rows: Array<[number, number, number]>): FiscalConfig['isr']['WEEKLY'] =>
  rows.map(([lower, fixed, percent]) => ({ lower, fixed, rate: percent / 100 }));

const isr = {
  WEEKLY: tariff([
    [0.01, 0, 1.92], [194.47, 3.71, 6.40], [1650.68, 96.95, 10.88], [2900.88, 232.96, 16],
    [3372.12, 308.35, 17.92], [4037.33, 427.56, 21.36], [8142.76, 1304.45, 23.52],
    [12834.09, 2407.86, 30], [24502.46, 5908.35, 32], [32669.92, 8521.94, 34], [98009.67, 30737.49, 35],
  ]),
  BIWEEKLY: tariff([
    [0.01, 0, 1.92], [416.71, 7.95, 6.40], [3537.16, 207.75, 10.88], [6216.16, 499.20, 16],
    [7225.96, 660.75, 17.92], [8651.41, 916.20, 21.36], [17448.76, 2795.25, 23.52],
    [27501.61, 5159.70, 30], [52505.26, 12660.75, 32], [70006.96, 18261.30, 34], [210020.71, 65866.05, 35],
  ]),
};
const common = {
  isr,
  minimumDailyWage: 315.04,
  sources: [
    'https://www.sat.gob.mx/minisitio/NormatividadRMFyRGCE/documentos2026/rmf/anexos/Anexo-8-RMF-2026_DOF-28122025.pdf',
    'https://dof.gob.mx/nota_detalle.php?codigo=5777649&fecha=31/12/2025',
    'https://www.dof.gob.mx/nota_detalle.php?codigo=5775534&fecha=09/12/2025',
  ],
};

/** Valores federales publicados. Completar zona, SBC, exenciones y aportaciones antes de crear una tabla. */
export const FISCAL_REFERENCE_2026 = [
  {
    ...common, label: 'Referencia federal · enero 2026', validFrom: '2026-01-01', validTo: '2026-01-31',
    umaDaily: 113.14, umaMonthly: 3439.46,
    subsidy: { maxMonthlyTaxable: 11492.66, monthlyUmaRate: 0.1559, divisor: 30.4 },
    sources: [...common.sources, 'https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2025/UMA/UMA2025.pdf'],
  },
  {
    ...common, label: 'Referencia federal · febrero a diciembre 2026', validFrom: '2026-02-01', validTo: '2026-12-31',
    umaDaily: 117.31, umaMonthly: 3566.22,
    subsidy: { maxMonthlyTaxable: 11492.66, monthlyUmaRate: 0.1502, divisor: 30.4 },
    sources: [...common.sources, 'https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/uma/UMA2026.pdf'],
  },
];
