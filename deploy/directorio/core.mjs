// Lógica del directorio de RELOchecador (sin red ni disco): empresas, claves, equipos y direcciones del túnel.
// El VPS solo reparte accesos a la VPN; los datos de cada empresa viven en su propio servidor.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export class DirError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const PUBLIC_KEY = /^[A-Za-z0-9+/]{43}=$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const normalizeKey = (key) => String(key ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const normalizeSlug = (slug) => String(slug ?? '').trim().toLowerCase();
export const keyHash = (slug, key) => sha256(`relo:${slug}:${normalizeKey(key)}`);
const tokenHash = (token) => sha256(`token:${token}`);

function scryptHash(secret, salt) { return scryptSync(normalizeKey(secret), salt, 32).toString('hex'); }
function equalHex(a, b) {
  const left = Buffer.from(a, 'hex'); const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}
const wrongAccess = () => new DirError(401, 'Empresa o clave incorrectas.');

/** @param {{state:any, net:any, save:()=>void, endpoint:string, now?:()=>Date}} deps */
export function createDirectory({ state, net, save, endpoint, now = () => new Date() }) {
  state.companies ??= {};

  const company = (slug) => state.companies[normalizeSlug(slug)];
  const subnet = (c) => `10.77.${c.n}`;
  const serverIp = (c) => `${subnet(c)}.1`;

  function freeAddress(c) {
    const used = new Set(c.devices.filter((d) => !d.revoked).map((d) => d.ip));
    for (let host = 2; host <= 254; host += 1) if (!used.has(`${subnet(c)}.${host}`)) return `${subnet(c)}.${host}`;
    throw new DirError(507, 'La empresa ya no tiene direcciones libres.');
  }

  function tunnelFor(c, device) {
    return {
      address: device.ip,
      hubPublicKey: net.hubPublicKey(),
      endpoint,
      allowedIps: [`${subnet(c)}.0/24`, "10.77.0.1/32"],
      keepalive: 25,
    };
  }

  function serverInfo(c) {
    if (!c.server?.fingerprint) return null;
    return { address: serverIp(c), port: c.server.port, fingerprint: c.server.fingerprint };
  }

  function answer(c, device, token) {
    return {
      ...(token ? { deviceToken: token } : {}),
      empresa: c.slug,
      nombreEmpresa: c.name,
      rol: device.role,
      etiqueta: device.label ?? null,
      sucursalId: device.branchId ?? null,
      tunel: tunnelFor(c, device),
      servidor: serverInfo(c),
    };
  }

  function applyPeer(c, device) { net.addPeer(device.publicKey, device.ip, c); }

  function revokeDevice(c, device) {
    if (device.revoked) return;
    device.revoked = true;
    net.removePeer(device.publicKey);
  }

  function createCompany({ slug, name, rhKey }) {
    const id = normalizeSlug(slug);
    if (!SLUG.test(id)) throw new DirError(400, 'El identificador de la empresa solo lleva letras, números y guiones.');
    if (state.companies[id]) throw new DirError(409, 'Esa empresa ya existe.');
    if (normalizeKey(rhKey).length < 4) throw new DirError(400, 'La clave de RH debe tener al menos 4 caracteres.');
    const taken = new Set(Object.values(state.companies).map((c) => c.n));
    let n = 1; while (taken.has(n)) n += 1;
    if (n > 254) throw new DirError(507, 'No quedan redes libres.');
    const salt = randomBytes(16).toString('hex');
    const c = { slug: id, name: String(name || id), n, rh: { salt, hash: scryptHash(rhKey, salt) }, keys: [], devices: [], server: null, createdAt: now().toISOString() };
    state.companies[id] = c;
    net.syncCompany(c);
    save();
    return { slug: id, name: c.name, red: `${subnet(c)}.0/24` };
  }

  function setRhKey(slug, rhKey) {
    const c = company(slug); if (!c) throw new DirError(404, 'No existe esa empresa.');
    if (normalizeKey(rhKey).length < 4) throw new DirError(400, 'La clave de RH debe tener al menos 4 caracteres.');
    const salt = randomBytes(16).toString('hex');
    c.rh = { salt, hash: scryptHash(rhKey, salt) };
    save();
  }

  function enroll({ empresa, clave, publicKey, nombre, rol }) {
    const c = company(empresa);
    if (!c) throw wrongAccess();
    if (!PUBLIC_KEY.test(String(publicKey ?? ''))) throw new DirError(400, 'La llave del equipo no es válida.');
    const name = String(nombre ?? '').trim().slice(0, 60) || 'Equipo';
    const isRh = equalHex(scryptHash(clave, c.rh.salt), c.rh.hash);
    let entry = null;
    if (!isRh) {
      const hash = keyHash(c.slug, clave);
      entry = c.keys.find((k) => equalHex(k.hash, hash));
      if (!entry) throw wrongAccess();
    }
    const role = isRh ? (rol === 'servidor' ? 'servidor' : 'rh') : entry.role;
    const existing = c.devices.find((d) => !d.revoked && d.publicKey === publicKey);

    if (entry) {
      const owner = c.devices.find((d) => !d.revoked && d.keyId === entry.id);
      if (owner && owner.publicKey !== publicKey) throw new DirError(409, 'Esa clave ya se usó en otro equipo. Pide a RH una clave nueva.');
    }
    if (role === 'servidor') {
      const current = c.devices.find((d) => !d.revoked && d.role === 'servidor');
      if (current && current.publicKey !== publicKey) {
        // El servidor se reemplaza solo con la clave de RH: se da de baja el anterior.
        revokeDevice(c, current);
      }
    }
    const token = randomBytes(32).toString('base64url');
    let device = existing;
    if (device) {
      device.tokenHash = tokenHash(token); device.name = name;
      if (device.role !== role) throw new DirError(409, 'Este equipo ya está registrado con otro tipo de acceso.');
    } else {
      device = {
        id: randomBytes(6).toString('hex'), role, name, publicKey,
        ip: role === 'servidor' ? serverIp(c) : freeAddress(c),
        keyId: entry?.id ?? null, label: entry?.label ?? null, branchId: entry?.branchId ?? null,
        tokenHash: tokenHash(token), createdAt: now().toISOString(), revoked: false,
      };
      c.devices.push(device);
    }
    applyPeer(c, device);
    save();
    return answer(c, device, token);
  }

  function byToken(token) {
    const hash = tokenHash(String(token ?? ''));
    for (const c of Object.values(state.companies)) {
      const device = c.devices.find((d) => d.tokenHash === hash);
      if (device) return { c, device };
    }
    return null;
  }
  function authed(token) {
    const found = byToken(token);
    if (!found || found.device.revoked) throw new DirError(401, 'Este equipo ya no tiene acceso. Vuelve a registrarlo.');
    return found;
  }

  function config(token) {
    const { c, device } = authed(token);
    return answer(c, device);
  }

  function setServer(token, { fingerprint, port }) {
    const { c, device } = authed(token);
    if (device.role !== 'servidor') throw new DirError(403, 'Solo el servidor de la empresa puede hacer esto.');
    if (!/^[0-9a-f]{64}$/.test(String(fingerprint ?? ''))) throw new DirError(400, 'La huella del certificado no es válida.');
    const number = Number(port);
    if (!Number.isInteger(number) || number < 1 || number > 65535) throw new DirError(400, 'El puerto no es válido.');
    c.server = { fingerprint, port: number, updatedAt: now().toISOString() };
    save();
  }

  /** El servidor manda la lista completa de claves vigentes; las que ya no estén se dan de baja con sus equipos. */
  function syncKeys(token, keys) {
    const { c, device } = authed(token);
    if (device.role !== 'servidor') throw new DirError(403, 'Solo el servidor de la empresa puede hacer esto.');
    if (!Array.isArray(keys) || keys.length > 5000) throw new DirError(400, 'La lista de claves no es válida.');
    const next = keys.map((k) => {
      if (!/^[0-9a-f]{64}$/.test(String(k?.hash)) || !k?.id) throw new DirError(400, 'Una clave de la lista no es válida.');
      if (!['telefono', 'tablet'].includes(k.role)) throw new DirError(400, 'Tipo de clave no válido.');
      return { id: String(k.id).slice(0, 60), hash: k.hash, role: k.role, label: k.label ? String(k.label).slice(0, 80) : null, branchId: k.branchId ?? null };
    });
    const alive = new Set(next.map((k) => k.id));
    for (const d of c.devices) if (!d.revoked && d.keyId && !alive.has(d.keyId)) revokeDevice(c, d);
    c.keys = next;
    save();
    return { claves: next.length };
  }

  function describe() {
    return Object.values(state.companies).map((c) => ({
      empresa: c.slug, nombre: c.name, red: `${subnet(c)}.0/24`,
      servidor: c.server ? 'registrado' : 'sin registrar',
      equipos: c.devices.filter((d) => !d.revoked).map((d) => ({ id: d.id, rol: d.role, nombre: d.name, ip: d.ip, etiqueta: d.label })),
    }));
  }

  function revoke(slug, deviceId) {
    const c = company(slug); if (!c) throw new DirError(404, 'No existe esa empresa.');
    const device = c.devices.find((d) => d.id === deviceId);
    if (!device) throw new DirError(404, 'No existe ese equipo.');
    revokeDevice(c, device); save();
  }

  function companyInfo(slug) {
    const c = company(slug); if (!c) throw new DirError(404, 'No existe esa empresa.');
    return {
      empresa: c.slug, nombre: c.name, red: `${subnet(c)}.0/24`, servidor: serverInfo(c),
      equipos: c.devices.filter((d) => !d.revoked).map((d) => ({ id: d.id, rol: d.role, nombre: d.name, ip: d.ip, etiqueta: d.label })),
    };
  }

  /** Baja total: quita de la VPN a todos los equipos, borra la empresa y deja libre su red. */
  function deleteCompany(slug) {
    const c = company(slug); if (!c) throw new DirError(404, 'No existe esa empresa.');
    for (const device of c.devices) revokeDevice(c, device);
    net.dropCompany(c);
    delete state.companies[c.slug];
    save();
  }

  /** Al arrancar, vuelve a dar de alta en la VPN a todos los equipos vigentes. */
  function restore() {
    for (const c of Object.values(state.companies)) {
      net.syncCompany(c);
      for (const d of c.devices) if (!d.revoked) applyPeer(c, d);
    }
  }

  return { createCompany, setRhKey, enroll, config, setServer, syncKeys, describe, companyInfo, deleteCompany, revoke, restore };
}
