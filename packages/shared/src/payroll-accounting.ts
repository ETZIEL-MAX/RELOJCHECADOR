import { z } from 'zod';

const concept = z.string().trim().min(1).max(40).regex(/^[A-Z0-9_]+$/);
const account = z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/);
const mapping = z.object({ code: concept, account });
const byConcept = <T extends { code: string }>(rows: T[]) => new Set(rows.map(({ code }) => code)).size === rows.length;

export const AccountingLayoutInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  netPayableAccount: account,
  perceptions: z.array(mapping).max(100).refine(byConcept, 'Hay conceptos de percepción repetidos'),
  deductions: z.array(mapping).max(100).refine(byConcept, 'Hay conceptos de deducción repetidos'),
  contributions: z.array(z.object({
    code: concept, expenseAccount: account, payableAccount: account,
  })).max(100).refine(byConcept, 'Hay claves de aportación repetidas'),
});
export type AccountingLayoutInput = z.infer<typeof AccountingLayoutInputSchema>;

export const AccountingLayoutSchema = z.object({
  version: z.number().int().positive(), config: AccountingLayoutInputSchema,
});
export type AccountingLayout = z.infer<typeof AccountingLayoutSchema>;
