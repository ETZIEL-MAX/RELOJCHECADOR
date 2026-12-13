import { z } from 'zod';

export const ROLES = ['ADMIN', 'HR', 'SUPERVISOR', 'EMPLOYEE'] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

/** ADMIN cumple cualquier guardia; el resto solo si su rol está en la lista. */
export function hasRole(role: Role, allowed: readonly Role[]): boolean {
  return role === 'ADMIN' || allowed.includes(role);
}
