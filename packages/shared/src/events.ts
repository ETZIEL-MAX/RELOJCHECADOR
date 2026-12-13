import { z } from 'zod';

/** Eventos de dominio (PLAN.md sección 4). Se publican vía outbox. */
export const DOMAIN_EVENT_TYPES = [
  'employee.created',
  'schedule.changed',
  'face.enrolled',
  'punch.recorded',
  'punch.rejected',
  'incident.created',
  'payroll.closed',
  'report.ready',
] as const;

export const DomainEventTypeSchema = z.enum(DOMAIN_EVENT_TYPES);
export type DomainEventType = z.infer<typeof DomainEventTypeSchema>;

export const DomainEventSchema = z.object({
  id: z.uuid(),
  type: DomainEventTypeSchema,
  companyId: z.string().min(1),
  occurredAt: z.iso.datetime(),
  payload: z.record(z.string(), z.unknown()),
});
export type DomainEvent = z.infer<typeof DomainEventSchema>;
