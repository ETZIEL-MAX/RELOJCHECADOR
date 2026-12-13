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

it('cifra y descifra la foto frontal de referencia y la foto temporal en REVIEW con AES-256-GCM y AAD', () => {
  const vault = new FaceVault(Buffer.alloc(32, 29));
  const owner = { companyId: 'c1', employeeId: 'e1', model: faceModel };
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);

  const sealedRef = vault.sealReference(owner, fakeJpeg);
  expect(vault.openReference(owner, sealedRef)).toEqual(fakeJpeg);
  expect(() => vault.openReference({ ...owner, employeeId: 'e2' }, sealedRef)).toThrow();

  const sealedReview = vault.sealReviewPhoto({ companyId: 'c1', employeeId: 'e1' }, fakeJpeg);
  expect(vault.openReviewPhoto({ companyId: 'c1', employeeId: 'e1' }, sealedReview)).toEqual(fakeJpeg);
  expect(() => vault.openReviewPhoto({ companyId: 'c1', employeeId: 'e2' }, sealedReview)).toThrow();
  expect(() => vault.openReference(owner, sealedReview)).toThrow();
});
