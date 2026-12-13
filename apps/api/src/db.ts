import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from './generated/prisma/client.js';
import { sqlitePath } from './sqlite-file.js';

export function createPrisma(databaseUrl: string): PrismaClient {
  const path = sqlitePath(databaseUrl);
  mkdirSync(dirname(path), { recursive: true });
  return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: path, timeout: 5000 }) });
}

export async function configureSqlite(db: PrismaClient) {
  await db.$queryRaw`PRAGMA journal_mode = WAL`;
  await db.$queryRaw`PRAGMA synchronous = NORMAL`;
  await db.$queryRaw`PRAGMA foreign_keys = ON`;
}

export type { PrismaClient };
