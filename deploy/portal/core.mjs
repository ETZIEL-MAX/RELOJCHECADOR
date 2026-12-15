// Lógica del portal de RELOchecador (sin red ni disco): cuentas, correo confirmado, empresa, equipos y baja.
// La cuenta del portal es la del dueño de la empresa; el panel de RH vive en el servidor de cada empresa.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export class PortalError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 letras: sin sesgo al usar un byte
const sha = (text) => createHash('sha256').update(text).digest('hex');
const scrypt = (password, salt) => scryptSync(password, salt, 32).toString('hex');
const sameHex = (a, b) => { const x = Buffer.from(a, 'hex'); const y = Buffer.from(b, 'hex'); return x.length === y.length && timingSafeEqual(x, y); };
const DUMMY = { salt: 'relo-portal-dummy', hash: scrypt('no-existe', 'relo-portal-dummy') };

const VERIFY_TTL = 24 * 3600_000;
const RESET_TTL = 3600_000;
const SESSION_TTL = 7 * 24 * 3600_000;

export function slugify(name) {
  const base = String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/g, '');
  return base || 'empresa';
}

const newCompanyKey = () => {
  const bytes = randomBytes(12);
  const letters = Array.from(bytes, (b) => KEY_ALPHABET[b % 32]).join('');
  return `${letters.slice(0, 4)}-${letters.slice(4, 8)}-${letters.slice(8)}`;
};

/** @param {{state:any, save:()=>void, dir:any, mail:{send:(m:{to:string,subject:string,text:string})=>Promise<void>}, baseUrl:string, now?:()=>number}} deps */
export function createPortal({ state, save, dir, mail, baseUrl, now = () => Date.now() }) {
  state.accounts ??= {};
  state.tokens ??= {};
  const sessions = new Map();
  const hits = new Map();
  const fail = (status, message) => new PortalError(status, message);

  function limit(key, max, windowMs = 600_000) {
    const t = now();
    const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (recent.length >= max) throw fail(429, 'Demasiados intentos. Espera unos minutos.');
    recent.push(t);
    hits.set(key, recent);
  }

  const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();
  function validCredentials(email, password) {
    if (!EMAIL.test(email)) throw fail(400, 'Escribe un correo válido.');
    if (String(password ?? '').length < 10) throw fail(400, 'La contraseña necesita al menos 10 caracteres.');
    if (String(password).length > 200) throw fail(400, 'La contraseña es demasiado larga.');
  }

  function issue(type, email, ttl) {
    const t = now();
    for (const [hash, entry] of Object.entries(state.tokens)) if (entry.exp < t) delete state.tokens[hash];
    const raw = randomBytes(32).toString('base64url');
    state.tokens[sha(raw)] = { type, email, exp: t + ttl };
    return raw;
  }
  function take(type, raw) {
    const hash = sha(String(raw ?? ''));
    const entry = state.tokens[hash];
    if (!entry || entry.type !== type || entry.exp < now()) throw fail(400, 'El enlace no es válido o ya venció. Pide uno nuevo.');
    delete state.tokens[hash];
    return entry;
  }

  async function send(to, subject, text) {
    try { await mail.send({ to, subject, text }); } catch (error) {
      console.error('No se pudo mandar el correo:', error.message);
      throw fail(502, 'No pudimos mandar el correo. Intenta de nuevo en unos minutos.');
    }
  }

  function account(email) { return state.accounts[normalizeEmail(email)]; }

  async function register({ email, password, empresa, acepto }, ip) {
    limit(`reg:${ip}`, 5, 3600_000);
    if (acepto !== true) throw fail(400, 'Para crear la cuenta confirma que leíste el aviso de privacidad.');
    const mailbox = normalizeEmail(email);
    validCredentials(mailbox, password);
    const name = String(empresa ?? '').trim().slice(0, 80);
    if (!name) throw fail(400, 'Escribe el nombre de tu empresa.');
    const existing = account(mailbox);
    if (existing?.verified) return { ok: true }; // no se revela qué correos ya existen
    if (!existing) {
      const salt = randomBytes(16).toString('hex');
      state.accounts[mailbox] = { email: mailbox, salt, hash: scrypt(password, salt), verified: false, pendingName: name, slug: null, privacyAcceptedAt: new Date(now()).toISOString(), createdAt: new Date(now()).toISOString() };
    }
    const token = issue('verify', mailbox, VERIFY_TTL);
    save();
    await send(mailbox, 'Confirma tu correo en RELO checador',
      `Hola,\n\nPara activar tu cuenta de RELO checador y crear tu empresa, abre este enlace (vale 24 horas):\n\n${baseUrl}/cuenta#verificar=${token}\n\nSi tú no lo pediste, ignora este correo.`);
    return { ok: true };
  }

  async function provisionCompany(acc, name) {
    const base = slugify(name);
    const rhKey = newCompanyKey();
    for (let i = 0; i < 30; i += 1) {
      const slug = i === 0 ? base : `${base.slice(0, 36)}-${i + 1}`;
      try {
        await dir.crear({ slug, name, rhKey });
        acc.slug = slug; acc.companyName = name; acc.pendingName = null;
        save();
        return { empresa: slug, nombre: name, clave: rhKey };
      } catch (error) {
        if (error.status === 409) continue;
        throw fail(error.status >= 500 || !error.status ? 502 : error.status, error.message);
      }
    }
    throw fail(409, 'No pudimos asignar un identificador a esa empresa. Prueba con otro nombre.');
  }

  async function verify(token, ip) {
    limit(`ver:${ip}`, 20, 3600_000);
    const entry = take('verify', token);
    const acc = account(entry.email);
    if (!acc) throw fail(400, 'El enlace no es válido o ya venció. Pide uno nuevo.');
    acc.verified = true;
    if (acc.slug) { save(); return { empresa: acc.slug, nombre: acc.companyName, clave: null }; }
    return provisionCompany(acc, acc.pendingName || 'Mi empresa');
  }

  async function login({ email, password }, ip) {
    const mailbox = normalizeEmail(email);
    limit(`login:${ip}`, 10);
    limit(`login:${mailbox}`, 5);
    const acc = account(mailbox);
    const salt = acc?.salt ?? DUMMY.salt;
    const ok = sameHex(scrypt(String(password ?? ''), salt), acc?.hash ?? DUMMY.hash) && Boolean(acc);
    if (!ok) throw fail(401, 'Correo o contraseña incorrectos.');
    if (!acc.verified) throw fail(403, 'Confirma tu correo primero: te mandamos un enlace.');
    const session = randomBytes(32).toString('base64url');
    sessions.set(sha(session), { email: mailbox, exp: now() + SESSION_TTL });
    return session;
  }

  function sessionAccount(session) {
    const entry = sessions.get(sha(String(session ?? '')));
    if (!entry || entry.exp < now()) { sessions.delete(sha(String(session ?? ''))); throw fail(401, 'Tu sesión terminó. Entra de nuevo.'); }
    const acc = account(entry.email);
    if (!acc) throw fail(401, 'Tu sesión terminó. Entra de nuevo.');
    return acc;
  }

  function logout(session) { sessions.delete(sha(String(session ?? ''))); }

  async function companyInfo(acc) {
    if (!acc.slug) return null;
    try { return await dir.empresa(acc.slug); } catch (error) {
      if (error.status === 404) { acc.slug = null; save(); return null; }
      throw fail(502, 'No pudimos consultar tu empresa. Intenta de nuevo.');
    }
  }

  async function me(session) {
    const acc = sessionAccount(session);
    return { email: acc.email, empresa: await companyInfo(acc) };
  }

  async function createCompany(session, { nombre }) {
    const acc = sessionAccount(session);
    if (acc.slug) throw fail(409, 'Tu cuenta ya tiene una empresa.');
    const name = String(nombre ?? '').trim().slice(0, 80);
    if (!name) throw fail(400, 'Escribe el nombre de tu empresa.');
    return provisionCompany(acc, name);
  }

  function requireCompany(acc) {
    if (!acc.slug) throw fail(404, 'Tu cuenta no tiene empresa.');
    return acc.slug;
  }

  async function regenerateKey(session) {
    const acc = sessionAccount(session);
    const slug = requireCompany(acc);
    const clave = newCompanyKey();
    try { await dir.claveRh(slug, clave); } catch (error) { throw fail(502, error.message); }
    return { clave };
  }

  async function revokeDevice(session, id) {
    const acc = sessionAccount(session);
    const slug = requireCompany(acc);
    const info = await companyInfo(acc);
    if (!info?.equipos.some((device) => device.id === id)) throw fail(404, 'No existe ese equipo.');
    try { await dir.revocar(slug, id); } catch (error) { throw fail(502, error.message); }
    return { ok: true };
  }

  async function deregister(session, { password, empresa }) {
    const acc = sessionAccount(session);
    limit(`baja:${acc.email}`, 5);
    if (!sameHex(scrypt(String(password ?? ''), acc.salt), acc.hash)) throw fail(401, 'La contraseña no es correcta.');
    const slug = requireCompany(acc);
    if (String(empresa ?? '').trim().toLowerCase() !== slug) throw fail(400, 'Escribe el identificador de tu empresa tal como aparece arriba.');
    try { await dir.baja(slug); } catch (error) { if (error.status !== 404) throw fail(502, error.message); }
    acc.slug = null; acc.companyName = null;
    save();
    return { ok: true };
  }

  async function forgot({ email }, ip) {
    limit(`forgot:${ip}`, 5, 3600_000);
    const acc = account(email);
    if (acc?.verified) {
      const token = issue('reset', acc.email, RESET_TTL);
      save();
      await send(acc.email, 'Cambia tu contraseña de RELO checador',
        `Para elegir una contraseña nueva abre este enlace (vale 1 hora):\n\n${baseUrl}/cuenta#restablecer=${token}\n\nSi tú no lo pediste, ignora este correo: tu contraseña sigue igual.`);
    }
    return { ok: true };
  }

  async function reset({ token, password }, ip) {
    limit(`reset:${ip}`, 10, 3600_000);
    if (String(password ?? '').length < 10) throw fail(400, 'La contraseña necesita al menos 10 caracteres.');
    const entry = take('reset', token);
    const acc = account(entry.email);
    if (!acc) throw fail(400, 'El enlace no es válido o ya venció. Pide uno nuevo.');
    acc.salt = randomBytes(16).toString('hex');
    acc.hash = scrypt(password, acc.salt);
    for (const [hash, s] of sessions) if (s.email === acc.email) sessions.delete(hash);
    save();
    return { ok: true };
  }

  return { register, verify, login, logout, me, createCompany, regenerateKey, revokeDevice, deregister, forgot, reset };
}
