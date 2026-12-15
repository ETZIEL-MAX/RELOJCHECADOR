import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { isIP } from 'node:net';

/**
 * Certificado propio para el servidor de la tablet. Las tablets no tienen un dominio público, así que los teléfonos
 * reconocen al servidor por la huella de este certificado (la reciben al registrarse), no por una autoridad.
 * Se arma a mano en formato DER para no depender de ninguna biblioteca ni de openssl, que Android no incluye.
 */
export interface SelfSigned {
  key: string;
  cert: string;
  /** SHA-256 del certificado, en minúsculas y sin separadores. */
  fingerprint: string;
}

const length = (size: number) => {
  if (size < 0x80) return Buffer.from([size]);
  const bytes = size.toString(16).padStart(size > 0xffff ? 6 : size > 0xff ? 4 : 2, '0');
  return Buffer.concat([Buffer.from([0x80 + bytes.length / 2]), Buffer.from(bytes, 'hex')]);
};
const der = (tag: number, ...parts: Buffer[]) => {
  const content = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), length(content.length), content]);
};
const sequence = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (hex: string) => der(0x06, Buffer.from(hex, 'hex'));
const OID = {
  ecdsaSha256: '2a8648ce3d040302', commonName: '550403', subjectAltName: '551d11', basicConstraints: '551d13',
  keyUsage: '551d0f', extendedKeyUsage: '551d25', serverAuth: '2b06010505070301',
};
const name = (common: string) => sequence(der(0x31, sequence(oid(OID.commonName), der(0x0c, Buffer.from(common)))));
const time = (date: Date) => der(0x17, Buffer.from(date.toISOString().replace(/^\d\d(\d\d)-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d).*/, '$1$2$3$4$5$6Z')));
const extension = (id: string, value: Buffer) => sequence(oid(id), der(0x01, Buffer.from([0xff])), der(0x04, value));
const plainExtension = (id: string, value: Buffer) => sequence(oid(id), der(0x04, value));

function address(host: string) {
  if (isIP(host) === 4) return der(0x87, Buffer.from(host.split('.').map(Number)));
  if (isIP(host) === 6) throw new Error('Direcciones IPv6 no soportadas');
  return der(0x82, Buffer.from(host));
}

const pem = (label: string, body: Buffer) =>
  `-----BEGIN ${label}-----\n${body.toString('base64').replace(/.{1,64}/g, '$&\n')}-----END ${label}-----\n`;

export function createSelfSigned({ names, days, now = new Date() }: { names: string[]; days: number; now?: Date }): SelfSigned {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const algorithm = sequence(oid(OID.ecdsaSha256));
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x7f) | 0x01; // positivo y sin ceros a la izquierda
  const notBefore = new Date(now.getTime() - 24 * 3_600_000);
  const notAfter = new Date(now.getTime() + days * 86_400_000);
  if (notAfter.getUTCFullYear() >= 2050) throw new Error('La vigencia llega al 2050');
  const common = name('RELOchecador');
  const tbs = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    algorithm,
    common,
    sequence(time(notBefore), time(notAfter)),
    common,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, sequence(
      extension(OID.basicConstraints, sequence()),
      extension(OID.keyUsage, der(0x03, Buffer.from([0x07, 0x80]))),
      plainExtension(OID.extendedKeyUsage, sequence(oid(OID.serverAuth))),
      plainExtension(OID.subjectAltName, sequence(...names.map(address))),
    )),
  );
  const signature = sign('sha256', tbs, { key: privateKey, dsaEncoding: 'der' });
  const certificate = sequence(tbs, algorithm, der(0x03, Buffer.concat([Buffer.from([0]), signature])));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: pem('CERTIFICATE', certificate),
    fingerprint: createHash('sha256').update(certificate).digest('hex'),
  };
}
