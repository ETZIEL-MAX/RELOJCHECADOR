import type { Role } from '@relochecador/shared';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  companyId: string;
  active: boolean;
  passwordHash: string;
  credentialVersion?: number;
  temporaryPasswordExpiresAt?: Date | null;
}

/** Interfaz pública del almacenamiento de usuarios del módulo auth. */
export interface UserRepository {
  findByEmail(email: string): Promise<AuthUser | null>;
  findById(id: string): Promise<AuthUser | null>;
  touchLogin?(id: string, at: Date): Promise<void>;
  replacePassword?(id: string, version: number, passwordHash: string): Promise<boolean>;
}
