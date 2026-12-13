import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import qrCode from 'qrcode';
import { z } from 'zod';
import type { Role } from '@relochecador/shared';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from './user.repository.js';

export const privilegedRole = (role: Role) => role === 'ADMIN' || role === 'HR';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const period = 30;

export class MfaService {
  private readonly key: Buffer;

  constructor(private readonly db: PrismaClient, master: Buffer) {
    this.key = Buffer.from(hkdfSync('sha256', master, '', 'relochecador/auth/totp/v1', 32));
  }

  private seal(userId: string, secret: string) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.from(userId));
    const encrypted = Buffer.concat([cipher.update(secret, 'ascii'), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url');
  }

  private open(userId: string, sealed: string) {
    const blob = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', this.key, blob.subarray(0, 12));
    decipher.setAAD(Buffer.from(userId));
    decipher.setAuthTag(blob.subarray(12, 28));
    return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString('ascii');
  }

  private generator(email: string, secret: string) {
    return new TOTP({ issuer: 'RELOchecador', label: email, secret: Secret.fromBase32(secret), digits: 6, period });
  }

  async setup(account: AuthUser) {
    const factor = await this.db.userMfa.findUnique({ where: { userId: account.id }, select: { userId: true } });
    if (factor) return undefined;
    const secret = new Secret({ size: 20 }).base32;
    const qr = await qrCode.toDataURL(this.generator(account.email, secret).toString(), { width: 216, margin: 3 });
    return { secret, qr, sealed: this.seal(account.id, secret) };
  }

  async verify(account: AuthUser, ticket: string, expiresAt: Date, code: string, setup?: string) {
    const tokenHash = digest(ticket);
    try {
      return await this.db.$transaction(async (tx) => {
        if (await tx.revokedSession.findUnique({ where: { tokenHash } })) return null;
        const factor = await tx.userMfa.findUnique({ where: { userId: account.id } });
        const sealedSecret = factor?.sealedSecret ?? setup;
        if (!sealedSecret || Boolean(factor) === Boolean(setup)) return null;
        let recoveryCodes: string[] | undefined;
        if (/^\d{6}$/.test(code)) {
          const now = Date.now();
          const generator = this.generator(account.email, this.open(account.id, sealedSecret));
          const delta = generator.validate({ token: code, timestamp: now, window: 1 });
          if (delta === null) return null;
          const lastStep = Math.floor(now / (period * 1000)) + delta;
          if (factor) {
            const changed = await tx.userMfa.updateMany({
              where: { userId: account.id, lastStep: { lt: lastStep } }, data: { lastStep },
            });
            if (changed.count !== 1) return null;
          } else {
            recoveryCodes = Array.from({ length: 8 }, () => randomBytes(10).toString('hex').toUpperCase().match(/.{5}/g)!.join('-'));
            await tx.userMfa.create({
              data: { userId: account.id, sealedSecret, lastStep,
                recoveryHashes: JSON.stringify(recoveryCodes.map((item) => digest(item.replaceAll('-', '')))) },
            });
            await tx.auditLog.create({
              data: { companyId: account.companyId, actorId: account.id, action: 'auth.mfa_enrolled', entity: 'User', entityId: account.id },
            });
          }
        } else {
          const hash = digest(code.replaceAll('-', '').toUpperCase());
          if (!factor) return null;
          const hashes = z.array(z.string()).parse(JSON.parse(factor.recoveryHashes));
          if (!hashes.includes(hash)) return null;
          const changed = await tx.userMfa.updateMany({
            where: { userId: account.id, recoveryHashes: factor.recoveryHashes },
            data: { recoveryHashes: JSON.stringify(hashes.filter((item) => item !== hash)) },
          });
          if (changed.count !== 1) return null;
          await tx.auditLog.create({
            data: { companyId: account.companyId, actorId: account.id, action: 'auth.mfa_recovery_used', entity: 'User', entityId: account.id },
          });
        }
        await tx.revokedSession.create({ data: { tokenHash, expiresAt } });
        return { recoveryCodes };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) return null;
      throw error;
    }
  }

  async allowAttempt(userId: string) {
    const interval = 5 * 60_000;
    const endsAt = new Date((Math.floor(Date.now() / interval) + 1) * interval);
    const row = await this.db.mfaAttemptWindow.upsert({
      where: { userId_endsAt: { userId, endsAt } },
      create: { userId, endsAt, count: 1 },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    return row.count <= 10;
  }
}
