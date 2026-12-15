// Protocolo PROXY v2: Traefik reenvía el TLS sin descifrar y, antes de los datos, manda la IP real de quien llamó.
const SIGNATURE = Buffer.from('0d0a0d0a000d0a515549540a', 'hex');

/** @returns {{needMore:true}|{none:true}|{ip:string|null,length:number}} */
export function parseProxyHeader(buffer) {
  const common = Math.min(buffer.length, SIGNATURE.length);
  if (!buffer.subarray(0, common).equals(SIGNATURE.subarray(0, common))) return { none: true };
  if (buffer.length < 16) return { needMore: true };
  const length = 16 + buffer.readUInt16BE(14);
  if (buffer.length < length) return { needMore: true };
  const command = buffer[12] & 0x0f;
  const family = buffer[13] >> 4;
  let ip = null;
  if (command === 1 && family === 1 && length >= 28) ip = [...buffer.subarray(16, 20)].join('.');
  else if (command === 1 && family === 2 && length >= 52) {
    const words = [];
    for (let i = 0; i < 8; i += 1) words.push(buffer.readUInt16BE(16 + i * 2).toString(16));
    ip = words.join(':');
  }
  return { ip, length };
}

/** Direcciones de las que se acepta un encabezado PROXY (Traefik en el mismo servidor). */
export function isPrivateAddress(address) {
  const value = String(address ?? '').replace(/^::ffff:/, '');
  if (value === '::1') return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(value);
  if (!m) return false;
  const a = Number(m[1]); const b = Number(m[2]);
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
