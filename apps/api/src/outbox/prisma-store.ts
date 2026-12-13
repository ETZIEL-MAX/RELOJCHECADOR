import type { PrismaClient } from '../generated/prisma/client.js';
import type { OutboxRecord, OutboxStore } from './dispatcher.js';

export class PrismaOutboxStore implements OutboxStore {
  constructor(private readonly prisma: PrismaClient) {}

  fetchPending(limit: number): Promise<OutboxRecord[]> {
    return this.prisma.outboxEvent.findMany({
      where: { dispatchedAt: null },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
  }

  async markDispatched(id: string, at: Date): Promise<void> {
    await this.prisma.outboxEvent.update({ where: { id }, data: { dispatchedAt: at } });
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { id },
      data: { attempts: { increment: 1 }, lastError: error.slice(0, 1000) },
    });
  }
}
