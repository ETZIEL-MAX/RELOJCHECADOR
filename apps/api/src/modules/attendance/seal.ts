import { createHash } from 'node:crypto';
import type { PrismaClient } from '../../db.js';

/** Sello de una checada: encadena sus datos fijos con el sello de la anterior. */
export function sealOf(prev: string, seq: number, row: {
  id: string; companyId: string; employeeId: string; type: string; at: Date; offlineCapturedAt: Date | null; method: string; deviceId: string | null;
}) {
  return createHash('sha256').update([
    prev, seq, row.id, row.companyId, row.employeeId, row.type, row.at.toISOString(),
    row.offlineCapturedAt?.toISOString() ?? '', row.method, row.deviceId ?? '',
  ].join('|')).digest('hex');
}

const genesis = '0'.repeat(64);

/** Sella, en orden, las checadas que aún no tienen sello. Devuelve cuántas selló. */
export async function sealPunches(db: PrismaClient, batch = 500): Promise<number> {
  let sealed = 0;
  for (;;) {
    const done = await db.$transaction(async (tx) => {
      const pending = await tx.punch.findMany({ where: { chainSeq: null }, orderBy: [{ at: 'asc' }, { id: 'asc' }], take: batch });
      if (!pending.length) return 0;
      const last = await tx.punch.findFirst({ where: { chainSeq: { not: null } }, orderBy: { chainSeq: 'desc' }, select: { chainSeq: true, chainHash: true } });
      let seq = last?.chainSeq ?? 0;
      let prev = last?.chainHash ?? genesis;
      for (const row of pending) {
        seq += 1;
        prev = sealOf(prev, seq, row);
        await tx.punch.update({ where: { id: row.id }, data: { chainSeq: seq, chainHash: prev } });
      }
      return pending.length;
    }, { timeout: 60_000 });
    sealed += done;
    if (done < batch) return sealed;
  }
}

export interface ChainReport { total: number; sealed: number; unsealed: number; ok: boolean; brokenAtSeq: number | null; reason: string | null }

/** Recalcula toda la cadena: detecta checadas cambiadas, borradas o intercaladas. */
export async function verifyChain(db: PrismaClient): Promise<ChainReport> {
  await sealPunches(db);
  const total = await db.punch.count();
  let prev = genesis;
  let expected = 1;
  let sealed = 0;
  let cursor = 0;
  for (;;) {
    const rows = await db.punch.findMany({ where: { chainSeq: { gt: cursor } }, orderBy: { chainSeq: 'asc' }, take: 1000 });
    if (!rows.length) break;
    for (const row of rows) {
      const seq = row.chainSeq!;
      if (seq !== expected) return { total, sealed, unsealed: total - sealed, ok: false, brokenAtSeq: expected, reason: 'Falta una checada en la cadena (fue borrada)' };
      if (sealOf(prev, seq, row) !== row.chainHash) return { total, sealed, unsealed: total - sealed, ok: false, brokenAtSeq: seq, reason: 'Una checada fue modificada' };
      prev = row.chainHash!;
      expected += 1;
      sealed += 1;
      cursor = seq;
    }
  }
  return { total, sealed, unsealed: total - sealed, ok: true, brokenAtSeq: null, reason: null };
}
