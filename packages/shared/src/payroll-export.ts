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

const asciiText = (max: number) => z.string().max(max).regex(/^[\x20-\x7e]*$/, 'Usa solo letras sin acentos, números y signos comunes');

/** Datos que dependen de la instalación de CONTPAQi (Interfaz → Reloj checador). Se capturan en el panel. */
export const ContpaqiTxtSettingsSchema = z.object({
  employeePrefix: asciiText(6),
  movementPrefix: asciiText(2),
  year: z.string().regex(/^\d{4}$/, 'Escribe el ejercicio con cuatro dígitos, por ejemplo 2026'),
  periodType: asciiText(9).refine((value) => value.trim().length > 0, 'Escribe el tipo de periodo, por ejemplo Semanal'),
  periodNumber: z.string().regex(/^\d{1,3}$/, 'Escribe el número del periodo, por ejemplo 12'),
  dateFormat: z.enum(['DD/MM/YYYY', 'YYYY-MM-DD']),
  decimalSeparator: z.enum(['.', ',']),
  decimals: z.union([z.literal(0), z.literal(2)]),
  concepts: z.partialRecord(ExportConceptSchema, z.object({
    description: asciiText(33).refine((value) => value.trim().length > 0, 'Escribe el nombre del tipo de incidencia'),
    value: z.enum(['quantity', 'amount']),
  })),
});
export type ContpaqiTxtSettings = z.infer<typeof ContpaqiTxtSettingsSchema>;

/** Importar empleados desde un Excel o CSV exportado de CONTPAQi Nóminas (clave, nombre y sueldo diario). */
export const EmployeeImportRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  file: z.base64().min(4).max(1_400_000),
  branchId: z.string().min(1),
  defaultSalary: z.number().positive().max(1_000_000).optional(),
  apply: z.boolean(),
});
export type EmployeeImportRequest = z.infer<typeof EmployeeImportRequestSchema>;
export const EmployeeImportResultSchema = z.object({
  applied: z.boolean(),
  created: z.number().int(),
  rows: z.array(z.object({
    line: z.number().int(), number: z.string(), name: z.string(),
    dailySalary: z.number().nullable(), status: z.enum(['NEW', 'EXISTS', 'ERROR']), message: z.string().nullable(),
  })),
});
export type EmployeeImportResult = z.infer<typeof EmployeeImportResultSchema>;
