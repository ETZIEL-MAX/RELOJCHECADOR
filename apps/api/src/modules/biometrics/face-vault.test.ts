import { expect, it } from 'vitest';
import { FaceVault } from './face-vault.js';
import { faceModel } from './face-policy.js';

it('cifra descriptores faciales y los vincula a una sola empresa, empleado y versión', () => {
  const vault = new FaceVault(Buffer.alloc(32, 16));
  const owner = { companyId: 'c1', employeeId: 'e1', model: faceModel };
  const descriptor = [1, ...Array<number>(1023).fill(0)];
  const vectors = [descriptor, descriptor, descriptor];
  const sealed = vault.seal(owner, vectors);
  expect(vault.open(owner, sealed)).toEqual(vectors);
  expect(vault.seal(owner, vectors).equals(sealed)).toBe(false);
  expect(() => vault.open({ ...owner, employeeId: 'e2' }, sealed)).toThrow();
  expect(() => vault.open({ ...owner, companyId: 'c2' }, sealed)).toThrow();
  expect(() => vault.open({ ...owner, model: 'otro-modelo' }, sealed)).toThrow();
});
