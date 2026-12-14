import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { normalizeEmbedding } from './face-policy.js';

type FaceIdentity = { companyId: string; employeeId: string; model: string };
type ReviewOwner = { companyId: string; employeeId: string };
const aad = (identity: FaceIdentity) => Buffer.from(JSON.stringify([identity.companyId, identity.employeeId, identity.model]));
const reviewAad = (owner: ReviewOwner) => Buffer.from(JSON.stringify(['review', owner.companyId, owner.employeeId]));

export class FaceVault {
  private readonly key: Buffer;

  constructor(key: Buffer) {
    if (key.length !== 32) throw new Error('La clave de biometría debe tener 32 bytes');
    this.key = Buffer.from(key);
  }

  seal(identity: FaceIdentity, embeddings: number[][]) {
    if (embeddings.length !== 1 && (embeddings.length < 3 || embeddings.length > 5)) {
      throw new Error('Se requiere un descriptor de foto o de tres a cinco descriptores de cámara');
    }
    const normalized = embeddings.map(normalizeEmbedding);
    if (normalized.some((item) => item === null)) throw new Error('Descriptor facial inválido');
    return this.encrypt(aad(identity), Buffer.from(JSON.stringify(normalized), 'utf8'));
  }

  sealReference(identity: FaceIdentity, jpeg: Buffer) {
    if (jpeg.length > 180_000 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Foto de referencia inválida');
    return this.encrypt(Buffer.concat([Buffer.from('photo:'), aad(identity)]), jpeg);
  }

  openReference(identity: FaceIdentity, payload: Uint8Array): Buffer {
    return this.decryptJpeg(Buffer.concat([Buffer.from('photo:'), aad(identity)]), payload, 'Foto de referencia inválida');
  }

  sealReviewPhoto(owner: ReviewOwner, jpeg: Buffer) {
    if (jpeg.length > 180_000 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Foto de revisión inválida');
    return this.encrypt(reviewAad(owner), jpeg);
  }

  openReviewPhoto(owner: ReviewOwner, payload: Uint8Array): Buffer {
    return this.decryptJpeg(reviewAad(owner), payload, 'Foto de revisión inválida');
  }

  private encrypt(context: Buffer, plaintext: Buffer) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(context);
    const data = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), data]);
  }

  private decryptJpeg(context: Buffer, payload: Uint8Array, errorMessage: string): Buffer {
    if (payload.byteLength < 31 || payload.byteLength > 180_100 || payload[0] !== 1) throw new Error(errorMessage);
    const decipher = createDecipheriv('aes-256-gcm', this.key, payload.subarray(1, 13));
    decipher.setAAD(context);
    decipher.setAuthTag(payload.subarray(13, 29));
    const jpeg = Buffer.concat([decipher.update(payload.subarray(29)), decipher.final()]);
    if (jpeg.length < 2 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error(errorMessage);
    return jpeg;
  }

  open(identity: FaceIdentity, payload: Uint8Array): number[][] {
    if (payload.byteLength < 30 || payload.byteLength > 150_000 || payload[0] !== 1) throw new Error('Plantilla facial inválida');
    const decipher = createDecipheriv('aes-256-gcm', this.key, payload.subarray(1, 13));
    decipher.setAAD(aad(identity));
    decipher.setAuthTag(payload.subarray(13, 29));
    const value: unknown = JSON.parse(Buffer.concat([decipher.update(payload.subarray(29)), decipher.final()]).toString('utf8'));
    if (!Array.isArray(value) || (value.length !== 1 && (value.length < 3 || value.length > 5))) {
      throw new Error('Plantilla facial inválida');
    }
    return value.map((item) => {
      const normalized = Array.isArray(item) && normalizeEmbedding(item);
      if (!normalized) throw new Error('Plantilla facial inválida');
      return normalized;
    });
  }
}
