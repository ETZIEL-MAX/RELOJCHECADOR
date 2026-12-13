import { z } from 'zod';

export const ExternalPayrollTargetSchema = z.enum(['CONTPAQI', 'NOI']);
export type ExternalPayrollTarget = z.infer<typeof ExternalPayrollTargetSchema>;

export const EXPORT_FIELDS = ['EMPLOYEE', 'CONCEPT', 'QUANTITY', 'AMOUNT', 'DATE', 'START', 'END', 'UNIT', 'CONSTANT'] as const;
export const EXPORT_CONCEPTS = [
  'ABSENCE', 'LATE_CONVERSION', 'SEVENTH_DAY', 'EARLY_LEAVE', 'OVERTIME_DOUBLE', 'OVERTIME_TRIPLE', 'HOLIDAY',
] as const;
export type ExportConcept = (typeof EXPORT_CONCEPTS)[number];
export const ExportFieldSchema = z.enum(EXPORT_FIELDS);
export const ExportConceptSchema = z.enum(EXPORT_CONCEPTS);

export const ExportTemplateInputSchema = z.object({
  sheetName: z.string().trim().min(1).max(31).refine((value) => !/[\\/:*?[\]]/.test(value) && !value.startsWith("'") && !value.endsWith("'")),
  headerRow: z.number().int().min(1).max(50),
  columns: z.array(z.object({
    header: z.string().trim().min(1).max(100),
    field: ExportFieldSchema,
    value: z.string().max(120).optional(),
  })).min(3).max(30),
  concepts: z.partialRecord(ExportConceptSchema, z.string().trim().min(1).max(60)),
}).refine(({ columns }) => {
  const fields = columns.map((column) => column.field);
  const containsValue = fields.includes('QUANTITY') || fields.includes('AMOUNT');
  return new Set(columns.map((column) => column.header.toLocaleLowerCase('es-MX'))).size === columns.length &&
    fields.filter((field) => field === 'EMPLOYEE').length === 1 &&
    fields.filter((field) => field === 'CONCEPT').length === 1 && containsValue;
}, { message: 'Incluye encabezados únicos, empleado, concepto y cantidad o importe' });
export type ExportTemplateInput = z.infer<typeof ExportTemplateInputSchema>;

export const ExportTemplateSchema = z.object({
  target: ExternalPayrollTargetSchema,
  version: z.number().int().positive(),
  config: ExportTemplateInputSchema,
});
export type ExportTemplate = z.infer<typeof ExportTemplateSchema>;

/** Puntos de partida editables. Los nombres instalados se confirman en el archivo de ejemplo. */
export const EXPORT_PRESETS: Record<ExternalPayrollTarget, ExportTemplateInput> = {
  CONTPAQI: {
    sheetName: 'Movimientos', headerRow: 1,
    columns: [
      { header: 'Código empleado', field: 'EMPLOYEE' }, { header: 'Concepto', field: 'CONCEPT' },
      { header: 'Fecha', field: 'DATE' }, { header: 'Valor', field: 'QUANTITY' },
      { header: 'Importe', field: 'AMOUNT' },
    ],
    concepts: {},
  },
  NOI: {
    sheetName: 'MovimientosNomina', headerRow: 1,
    columns: [
      { header: 'Clave del trabajador', field: 'EMPLOYEE' }, { header: 'Clave del concepto', field: 'CONCEPT' },
      { header: 'Tipo de aplicación', field: 'CONSTANT' }, { header: 'Fecha de inicio', field: 'START' },
      { header: 'Fecha de fin', field: 'END' }, { header: 'Monto', field: 'AMOUNT' },
    ],
    concepts: {},
  },
};
