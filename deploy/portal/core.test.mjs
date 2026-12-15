import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPortal, PortalError, slugify } from './core.mjs';

function setup(overrides = {}) {
  const sent = []; const companies = {}; let clock = 1_000_000; const log = [];
  const dir = {
    async crear({ slug, name, rhKey }) {
      if (companies[slug]) throw Object.assign(new Error('Esa empresa ya existe.'), { status: 409 });
      companies[slug] = { name, rhKey, equipos: [{ id: 'e1', rol: 'servidor', nombre: 'Tablet', ip: '10.77.1.1', etiqueta: null }] };
      log.push(['crear', slug]);
    },
    async empresa(slug) {
      const c = companies[slug]; if (!c) throw Object.assign(new Error('No existe esa empresa.'), { status: 404 });
      return { empresa: slug, nombre: c.name, red: '10.77.1.0/24', servidor: null, equipos: c.equipos };
    },
    async claveRh(slug, rhKey) { companies[slug].rhKey = rhKey; log.push(['clave', slug]); },
    async revocar(slug, id) { companies[slug].equipos = companies[slug].equipos.filter((e) => e.id !== id); log.push(['revocar', slug, id]); },
    async baja(slug) { delete companies[slug]; log.push(['baja', slug]); },
  };
  const mail = { async send(message) { sent.push(message); } };
  const portal = createPortal({ state: {}, save() {}, dir, mail, baseUrl: 'https://reloj.example:8445', now: () => clock, ...overrides });
  const tokenFrom = (message) => /#(?:verificar|restablecer)=([\w-]+)/.exec(message.text)[1];
  return { portal, sent, companies, log, dir, tokenFrom, advance: (ms) => { clock += ms; } };
}
const expectError = async (promise, status) => assert.rejects(promise, (e) => e instanceof PortalError && e.status === status);
const PASS = 'una-clave-larga-123';

async function registered(ctx, email = 'rh@empresa.mx', name = 'Taller Pérez') {
  await ctx.portal.register({ email, password: PASS, empresa: name, acepto: true }, 'ip1');
  return ctx.portal.verify(ctx.tokenFrom(ctx.sent.at(-1)), 'ip1');
}

test('slugify quita acentos y deja un identificador válido para el directorio', () => {
  assert.equal(slugify('Taller Pérez & Hijos, S.A.'), 'taller-perez-hijos-s-a');
  assert.equal(slugify('###'), 'empresa');
  assert.ok(/^[a-z0-9][a-z0-9-]{0,39}$/.test(slugify('x'.repeat(100))));
});

test('registrar manda un correo de confirmación y no crea la empresa hasta confirmarlo', async () => {
  const ctx = setup();
  assert.deepEqual(await ctx.portal.register({ email: 'RH@Empresa.mx ', password: PASS, empresa: 'Taller Pérez', acepto: true }, 'ip1'), { ok: true });
  assert.equal(ctx.sent.length, 1);
  assert.equal(ctx.sent[0].to, 'rh@empresa.mx');
  assert.match(ctx.sent[0].text, /https:\/\/reloj\.example:8445\/cuenta#verificar=/);
  assert.deepEqual(ctx.log, []);
});

test('confirmar el correo crea la empresa y muestra su contraseña una sola vez', async () => {
  const ctx = setup();
  const result = await registered(ctx);
  assert.equal(result.empresa, 'taller-perez');
  assert.equal(result.nombre, 'Taller Pérez');
  assert.match(result.clave, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(ctx.companies['taller-perez'].rhKey, result.clave);
  await expectError(ctx.portal.verify(ctx.tokenFrom(ctx.sent[0]), 'ip1'), 400);
});

test('dos empresas con el mismo nombre reciben identificadores distintos', async () => {
  const ctx = setup();
  const a = await registered(ctx, 'a@x.mx', 'Mi Tienda');
  const b = await registered(ctx, 'b@x.mx', 'Mi Tienda');
  assert.notEqual(a.empresa, b.empresa);
  assert.match(b.empresa, /^mi-tienda-\d+$/);
});

test('rechaza correos o contraseñas inválidos y no revela si un correo ya existe', async () => {
  const ctx = setup();
  await expectError(ctx.portal.register({ email: 'no-es-correo', password: PASS, empresa: 'X', acepto: true }, 'ip1'), 400);
  await expectError(ctx.portal.register({ email: 'a@x.mx', password: 'corta', empresa: 'X', acepto: true }, 'ip1'), 400);
  await expectError(ctx.portal.register({ email: 'a@x.mx', password: PASS, empresa: '', acepto: true }, 'ip1'), 400);
  await registered(ctx, 'dup@x.mx');
  const before = ctx.sent.length;
  assert.deepEqual(await ctx.portal.register({ email: 'dup@x.mx', password: 'otra-clave-larga-9', empresa: 'Otra', acepto: true }, 'ip2'), { ok: true });
  assert.equal(ctx.sent.length, before);
});

test('un enlace de confirmación vencido ya no sirve', async () => {
  const ctx = setup();
  await ctx.portal.register({ email: 'a@x.mx', password: PASS, empresa: 'X', acepto: true }, 'ip1');
  ctx.advance(25 * 3600_000);
  await expectError(ctx.portal.verify(ctx.tokenFrom(ctx.sent[0]), 'ip1'), 400);
});

test('entrar exige correo confirmado y da el mismo error para correo o contraseña mal', async () => {
  const ctx = setup();
  await ctx.portal.register({ email: 'a@x.mx', password: PASS, empresa: 'X', acepto: true }, 'ip1');
  await expectError(ctx.portal.login({ email: 'a@x.mx', password: PASS }, 'ip1'), 403);
  await ctx.portal.verify(ctx.tokenFrom(ctx.sent[0]), 'ip1');
  await expectError(ctx.portal.login({ email: 'a@x.mx', password: 'mala-mala-mala' }, 'ip1'), 401);
  await expectError(ctx.portal.login({ email: 'nadie@x.mx', password: PASS }, 'ip1'), 401);
  const session = await ctx.portal.login({ email: 'a@x.mx', password: PASS }, 'ip1');
  assert.equal((await ctx.portal.me(session)).email, 'a@x.mx');
  ctx.portal.logout(session);
  await expectError(ctx.portal.me(session), 401);
});

test('el sexto intento fallido seguido se bloquea', async () => {
  const ctx = setup();
  await registered(ctx, 'a@x.mx');
  for (let i = 0; i < 5; i += 1) await expectError(ctx.portal.login({ email: 'a@x.mx', password: 'mala-mala-mala' }, 'ipx'), 401);
  await expectError(ctx.portal.login({ email: 'a@x.mx', password: PASS }, 'ipx'), 429);
});

test('el panel muestra los equipos y solo se pueden dar de baja los de la propia empresa', async () => {
  const ctx = setup();
  await registered(ctx);
  const session = await ctx.portal.login({ email: 'rh@empresa.mx', password: PASS }, 'ip1');
  const me = await ctx.portal.me(session);
  assert.equal(me.empresa.empresa, 'taller-perez');
  assert.equal(me.empresa.equipos.length, 1);
  await expectError(ctx.portal.revokeDevice(session, 'ajeno'), 404);
  await ctx.portal.revokeDevice(session, 'e1');
  assert.deepEqual(ctx.log.at(-1), ['revocar', 'taller-perez', 'e1']);
});

test('regenerar la contraseña de la empresa cambia la que piden las apps', async () => {
  const ctx = setup();
  const first = await registered(ctx);
  const session = await ctx.portal.login({ email: 'rh@empresa.mx', password: PASS }, 'ip1');
  const { clave } = await ctx.portal.regenerateKey(session);
  assert.notEqual(clave, first.clave);
  assert.equal(ctx.companies['taller-perez'].rhKey, clave);
});

test('la baja pide la contraseña de la cuenta y el nombre de la empresa, y libera todo', async () => {
  const ctx = setup();
  await registered(ctx);
  const session = await ctx.portal.login({ email: 'rh@empresa.mx', password: PASS }, 'ip1');
  await expectError(ctx.portal.deregister(session, { password: 'mala-mala-mala', empresa: 'taller-perez' }), 401);
  await expectError(ctx.portal.deregister(session, { password: PASS, empresa: 'otra' }), 400);
  assert.ok(ctx.companies['taller-perez']);
  await ctx.portal.deregister(session, { password: PASS, empresa: 'Taller-Perez' });
  assert.equal(ctx.companies['taller-perez'], undefined);
  assert.equal((await ctx.portal.me(session)).empresa, null);
  const again = await ctx.portal.createCompany(session, { nombre: 'Taller Nuevo' });
  assert.equal(again.empresa, 'taller-nuevo');
});

test('olvidé mi contraseña: el enlace cambia la clave y cierra las sesiones abiertas', async () => {
  const ctx = setup();
  await registered(ctx);
  const session = await ctx.portal.login({ email: 'rh@empresa.mx', password: PASS }, 'ip1');
  assert.deepEqual(await ctx.portal.forgot({ email: 'nadie@x.mx' }, 'ip1'), { ok: true });
  const before = ctx.sent.length;
  await ctx.portal.forgot({ email: 'rh@empresa.mx' }, 'ip1');
  assert.equal(ctx.sent.length, before + 1);
  await ctx.portal.reset({ token: ctx.tokenFrom(ctx.sent.at(-1)), password: 'nueva-clave-larga-77' }, 'ip1');
  await expectError(ctx.portal.me(session), 401);
  await expectError(ctx.portal.login({ email: 'rh@empresa.mx', password: PASS }, 'ip1'), 401);
  assert.ok(await ctx.portal.login({ email: 'rh@empresa.mx', password: 'nueva-clave-larga-77' }, 'ip1'));
});

test('si no se puede mandar el correo, el registro avisa en vez de callar', async () => {
  const ctx = setup({ mail: { async send() { throw new Error('smtp caído'); } } });
  await expectError(ctx.portal.register({ email: 'a@x.mx', password: PASS, empresa: 'X', acepto: true }, 'ip1'), 502);
});

test('no se puede crear la cuenta sin aceptar el aviso de privacidad, y queda registrada la aceptación', async () => {
  const ctx = setup();
  await expectError(ctx.portal.register({ email: 'a@x.mx', password: PASS, empresa: 'X' }, 'ip1'), 400);
  await expectError(ctx.portal.register({ email: 'a@x.mx', password: PASS, empresa: 'X', acepto: false }, 'ip1'), 400);
  assert.equal(ctx.sent.length, 0);
  const state = {};
  const c2 = setup({ state });
  await c2.portal.register({ email: 'a@x.mx', password: PASS, empresa: 'X', acepto: true }, 'ip1');
  assert.ok(state.accounts['a@x.mx'].privacyAcceptedAt);
});
