import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AuthUser, UserRepository } from './user.repository.js';

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findByEmail(email: string): Promise<AuthUser | null> {
    return this.prisma.user.findUnique({ where: { email }, select: SELECT });
  }

  findById(id: string): Promise<AuthUser | null> {
    return this.prisma.user.findUnique({ where: { id }, select: SELECT });
  }

  async touchLogin(id: string, at: Date): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { lastLoginAt: at } });
  }

  async replacePassword(id: string, version: number, passwordHash: string): Promise<boolean> {
    const result = await this.prisma.user.updateMany({
      where: { id, active: true, credentialVersion: version, OR: [
        { temporaryPasswordExpiresAt: null },
        { temporaryPasswordExpiresAt: { gt: new Date() } },
      ] },
      data: { passwordHash, temporaryPasswordExpiresAt: null, credentialVersion: { increment: 1 } },
    });
    return result.count === 1;
  }
}

const SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  companyId: true,
  active: true,
  passwordHash: true,
  credentialVersion: true,
  temporaryPasswordExpiresAt: true,
} as const;
