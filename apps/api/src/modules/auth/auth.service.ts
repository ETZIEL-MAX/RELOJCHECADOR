import type { PublicUser } from '@relochecador/shared';
import { hashPassword, verifyPassword } from './password.js';
import type { AuthUser, UserRepository } from './user.repository.js';

// Hash de relleno para que un correo inexistente tarde lo mismo que uno real (evita enumerar usuarios).
const dummyHash = hashPassword('relleno-para-tiempo-constante');

export class AuthService {
  constructor(private readonly users: UserRepository) {}

  /** Devuelve el usuario si las credenciales son válidas y está activo; si no, null. */
  async login(email: string, password: string): Promise<AuthUser | null> {
    const user = await this.users.findByEmail(email);
    if (!user) {
      await verifyPassword(await dummyHash, password);
      return null;
    }
    const ok = await verifyPassword(user.passwordHash, password);
    if (!ok || !credentialIsUsable(user)) return null;
    await this.users.touchLogin?.(user.id, new Date());
    return user;
  }

  async me(id: string): Promise<PublicUser | null> {
    const user = await this.account(id);
    return user ? toPublic(user) : null;
  }

  async account(id: string) {
    const user = await this.users.findById(id);
    return user && credentialIsUsable(user) ? user : null;
  }

  async changePassword(id: string, version: number, current: string, next: string): Promise<AuthUser | null> {
    const user = await this.users.findById(id);
    if (!user || !credentialIsUsable(user) || (user.credentialVersion ?? 0) !== version ||
        !(await verifyPassword(user.passwordHash, current)) || !this.users.replacePassword) return null;
    const passwordHash = await hashPassword(next);
    if (!await this.users.replacePassword(id, version, passwordHash)) return null;
    return { ...user, passwordHash, credentialVersion: version + 1, temporaryPasswordExpiresAt: null };
  }
}

export function credentialIsUsable(user: AuthUser) {
  return user.active && (!user.temporaryPasswordExpiresAt || user.temporaryPasswordExpiresAt.getTime() > Date.now());
}

export function toPublic(u: AuthUser): PublicUser {
  return {
    id: u.id, email: u.email, name: u.name, role: u.role, companyId: u.companyId,
    ...(u.temporaryPasswordExpiresAt && { passwordChangeRequired: true }),
  };
}
