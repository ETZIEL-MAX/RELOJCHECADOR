import { z } from 'zod';

export const BANK_FIELDS = ['CLABE', 'NET', 'EMPLOYEE', 'NAME', 'PAYMENT_DATE', 'REFERENCE', 'CONSTANT'] as const;
const BankFieldSchema = z.enum(BANK_FIELDS);
const safeText = z.string().trim().max(150).refine((value) =>
  !/^[=+@-]/.test(value) && !/[\r\n\t]/.test(value), 'El campo contiene caracteres no permitidos');
export const BankLayoutInputSchema = z.object({
  name: safeText.pipe(z.string().min(1)),
  delimiter: z.enum([',', ';', '\t']),
  header: z.boolean(),
  utf8Bom: z.boolean(),
  amountFormat: z.enum(['DECIMAL', 'CENTS']),
  dateFormat: z.enum(['ISO', 'COMPACT']),
  columns: z.array(z.object({
    header: safeText.pipe(z.string().min(1)),
    field: BankFieldSchema,
    value: safeText.optional(),
  })).min(2).max(20),
}).refine(({ columns }) => {
  const fields = columns.map(({ field }) => field);
  return fields.filter((field) => field === 'CLABE').length === 1 && fields.filter((field) => field === 'NET').length === 1 &&
    new Set(columns.map(({ header }) => header.toLowerCase())).size === columns.length;
}, 'Incluye CLABE e importe una sola vez y usa encabezados únicos');
export type BankLayoutInput = z.infer<typeof BankLayoutInputSchema>;
export const BankLayoutSchema = z.object({ version: z.number().int().positive(), config: BankLayoutInputSchema });
export type BankLayout = z.infer<typeof BankLayoutSchema>;

export function validClabe(value: string) {
  if (!/^\d{18}$/.test(value) || /^0+$/.test(value)) return false;
  const weights = [3, 7, 1];
  const digits = [...value];
  const sum = digits.slice(0, 17).reduce((total, digit, index) => total + Number(digit) * weights[index % 3]! % 10, 0);
  return Number(digits[17]) === (10 - sum % 10) % 10;
}

export const BankDestinationSchema = z.object({
  employeeNumber: z.string().trim().min(1).max(30),
  clabe: z.string().refine(validClabe, 'CLABE inválida'),
  reference: safeText.optional(),
});
export const BankDestinationsSchema = z.array(BankDestinationSchema).min(1).max(500).refine((items) =>
  new Set(items.map(({ employeeNumber }) => employeeNumber)).size === items.length &&
  new Set(items.map(({ clabe }) => clabe)).size === items.length,
  'Los empleados y las CLABE deben ser únicos');
export type BankDestination = z.infer<typeof BankDestinationSchema>;

export const BANK_LAYOUT_DEFAULT: BankLayoutInput = {
  name: 'Plantilla bancaria', delimiter: ',', header: true, utf8Bom: false, amountFormat: 'DECIMAL', dateFormat: 'ISO',
  columns: [
    { header: 'CLABE', field: 'CLABE' }, { header: 'Importe', field: 'NET' },
    { header: 'Empleado', field: 'EMPLOYEE' }, { header: 'Referencia', field: 'REFERENCE' },
  ],
};
