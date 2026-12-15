import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDirectory, DirError, keyHash } from './core.mjs';

const pk = (n) => Buffer.alloc(32, n).toString('base64');
function setup() {
  const calls = [];
  const net = { hubPublicKey: () => pk(250), addPeer: (p, ip) => calls.push(['add', p, ip]), removePeer: (p) => calls.push(['remove', p]), syncCompany: (c) => calls.push(['sync', c.slug]), dropCompany: (c) => calls.push(['drop', c.slug]) };
  const state = {}; let saves = 0;
  const dir = createDirectory({ state, net, save: () => { saves += 1; }, endpoint: '3.18.181.56:51820' });
  return { dir, calls, state, saves: () => saves };
}
const expectError = (fn, status) => assert.throws(fn, (e) => e instanceof DirError && e.status === status);

test('crea una empresa con su propia red y rechaza repetidas', () => {
  const { dir } = setup();
  assert.equal(dir.createCompany({ slug: 'Test', name: 'Prueba', rhKey: '1234' }).red, '10.77.1.0/24');
  assert.equal(dir.createCompany({ slug: 'otra', name: 'Otra', rhKey: 'abcd' }).red, '10.77.2.0/24');
  expectError(() => dir.createCompany({ slug: 'test', name: 'x', rhKey: '1234' }), 409);
  expectError(() => dir.createCompany({ slug: 'mal nombre', name: 'x', rhKey: '1234' }), 400);
  expectError(() => dir.createCompany({ slug: 'corta', name: 'x', rhKey: '12' }), 400);
});

test('el servidor se registra con la clave de RH y recibe la dirección .1', () => {
  const { dir, calls } = setup();
  dir.createCompany({ slug: 'test', name: 'Prueba', rhKey: '1234' });
  const r = dir.enroll({ empresa: ' TEST ', clave: '1234', publicKey: pk(1), nombre: 'Tablet', rol: 'servidor' });
  assert.equal(r.rol, 'servidor');
  assert.equal(r.tunel.address, '10.77.1.1');
  // La red de la empresa y el VPS (10.77.0.1): la puerta pública entra desde ahí y la respuesta tiene que poder regresar.
  assert.deepEqual(r.tunel.allowedIps, ['10.77.1.0/24', '10.77.0.1/32']);
  assert.equal(r.servidor, null);
  assert.ok(r.deviceToken.length > 20);
  assert.deepEqual(calls.at(-1), ['add', pk(1), '10.77.1.1']);
});

test('clave de RH o empresa incorrectas dan el mismo error', () => {
  const { dir } = setup();
  dir.createCompany({ slug: 'test', name: 'Prueba', rhKey: '1234' });
  expectError(() => dir.enroll({ empresa: 'test', clave: '9999', publicKey: pk(1), nombre: 'x', rol: 'servidor' }), 401);
  expectError(() => dir.enroll({ empresa: 'nadie', clave: '1234', publicKey: pk(1), nombre: 'x', rol: 'servidor' }), 401);
  expectError(() => dir.enroll({ empresa: 'test', clave: '1234', publicKey: 'corta', nombre: 'x', rol: 'servidor' }), 400);
});

function withServer() {
  const ctx = setup();
  ctx.dir.createCompany({ slug: 'test', name: 'Prueba', rhKey: '1234' });
  const server = ctx.dir.enroll({ empresa: 'test', clave: '1234', publicKey: pk(1), nombre: 'Tablet', rol: 'servidor' });
  const fp = 'a'.repeat(64);
  ctx.dir.setServer(server.deviceToken, { fingerprint: fp, port: 8443 });
  const keys = [
    { id: 'k1', hash: keyHash('test', 'ABCD-EFGH-JKLM'), role: 'telefono', label: 'Ana Pérez' },
    { id: 'k2', hash: keyHash('test', 'QRST-UVWX-2345'), role: 'tablet', label: 'Sucursal Centro', branchId: 'b1' },
  ];
  ctx.dir.syncKeys(server.deviceToken, keys);
  return { ...ctx, server, fp };
}

test('un empleado entra con la clave que generó RH y recibe los datos del servidor', () => {
  const { dir, fp } = withServer();
  const r = dir.enroll({ empresa: 'test', clave: 'abcd efgh-jklm', publicKey: pk(2), nombre: 'Celular de Ana', rol: 'telefono' });
  assert.equal(r.rol, 'telefono');
  assert.equal(r.etiqueta, 'Ana Pérez');
  assert.equal(r.tunel.address, '10.77.1.2');
  assert.deepEqual(r.servidor, { address: '10.77.1.1', port: 8443, fingerprint: fp });
});

test('una tablet fija queda ligada a su sucursal', () => {
  const { dir } = withServer();
  const r = dir.enroll({ empresa: 'test', clave: 'QRST-UVWX-2345', publicKey: pk(3), nombre: 'Tablet', rol: 'tablet' });
  assert.equal(r.rol, 'tablet');
  assert.equal(r.sucursalId, 'b1');
});

test('una clave de empleado nunca da rol de servidor aunque lo pida', () => {
  const { dir } = withServer();
  const r = dir.enroll({ empresa: 'test', clave: 'ABCD-EFGH-JKLM', publicKey: pk(9), nombre: 'x', rol: 'servidor' });
  assert.equal(r.rol, 'telefono');
  assert.notEqual(r.tunel.address, '10.77.1.1');
});

test('una clave de empleado no se puede usar en un segundo equipo, pero el mismo equipo puede volver', () => {
  const { dir } = withServer();
  const first = dir.enroll({ empresa: 'test', clave: 'ABCD-EFGH-JKLM', publicKey: pk(2), nombre: 'A', rol: 'telefono' });
  expectError(() => dir.enroll({ empresa: 'test', clave: 'ABCD-EFGH-JKLM', publicKey: pk(7), nombre: 'B', rol: 'telefono' }), 409);
  const again = dir.enroll({ empresa: 'test', clave: 'ABCD-EFGH-JKLM', publicKey: pk(2), nombre: 'A', rol: 'telefono' });
  assert.equal(again.tunel.address, first.tunel.address);
});

test('quitar una clave de la lista da de baja el equipo y su acceso a la VPN', () => {
  const { dir, calls, server } = withServer();
  const phone = dir.enroll({ empresa: 'test', clave: 'ABCD-EFGH-JKLM', publicKey: pk(2), nombre: 'A', rol: 'telefono' });
  dir.syncKeys(server.deviceToken, [{ id: 'k2', hash: keyHash('test', 'QRST-UVWX-2345'), role: 'tablet', label: 'Sucursal Centro', branchId: 'b1' }]);
  assert.deepEqual(calls.at(-1), ['remove', pk(2)]);
  expectError(() => dir.config(phone.deviceToken), 401);
  expectError(() => dir.enroll({ empresa: 'test', clave: 'ABCD-EFGH-JKLM', publicKey: pk(2), nombre: 'A', rol: 'telefono' }), 401);
});

test('solo el servidor puede publicar claves y huella', () => {
  const { dir } = withServer();
  const phone = dir.enroll({ empresa: 'test', clave: 'ABCD-EFGH-JKLM', publicKey: pk(2), nombre: 'A', rol: 'telefono' });
  expectError(() => dir.syncKeys(phone.deviceToken, []), 403);
  expectError(() => dir.setServer(phone.deviceToken, { fingerprint: 'a'.repeat(64), port: 8443 }), 403);
  expectError(() => dir.syncKeys('inventado', []), 401);
});

test('un servidor nuevo con la clave de RH reemplaza al anterior', () => {
  const { dir, calls } = withServer();
  const next = dir.enroll({ empresa: 'test', clave: '1234', publicKey: pk(8), nombre: 'Tablet nueva', rol: 'servidor' });
  assert.equal(next.tunel.address, '10.77.1.1');
  assert.ok(calls.some((c) => c[0] === 'remove' && c[1] === pk(1)));
});

test('el equipo de RH recibe dirección propia y ve el servidor', () => {
  const { dir } = withServer();
  const r = dir.enroll({ empresa: 'test', clave: '1234', publicKey: pk(5), nombre: 'PC de RH', rol: 'rh' });
  assert.equal(r.rol, 'rh');
  assert.equal(r.tunel.address, '10.77.1.2');
  assert.equal(r.servidor.address, '10.77.1.1');
});

test('las empresas no se mezclan', () => {
  const { dir } = withServer();
  dir.createCompany({ slug: 'otra', name: 'Otra', rhKey: 'abcd' });
  expectError(() => dir.enroll({ empresa: 'otra', clave: 'ABCD-EFGH-JKLM', publicKey: pk(6), nombre: 'x', rol: 'telefono' }), 401);
});

test('dar de baja una empresa revoca todos sus equipos, libera su red y borra sus datos', () => {
  const { dir, calls, state } = setup();
  dir.createCompany({ slug: 'uno', name: 'Uno', rhKey: '1234' });
  dir.createCompany({ slug: 'dos', name: 'Dos', rhKey: '5678' });
  dir.enroll({ empresa: 'uno', clave: '1234', publicKey: pk(1), nombre: 'Tablet', rol: 'servidor' });
  dir.enroll({ empresa: 'uno', clave: '1234', publicKey: pk(2), nombre: 'PC', rol: 'rh' });
  calls.length = 0;
  dir.deleteCompany('UNO');
  assert.deepEqual(calls.filter((c) => c[0] === 'remove').map((c) => c[1]).sort(), [pk(1), pk(2)].sort());
  assert.ok(calls.some((c) => c[0] === 'drop' && c[1] === 'uno'));
  assert.equal(state.companies.uno, undefined);
  assert.equal(dir.describe().length, 1);
  // la red 10.77.1.0/24 queda libre para la siguiente empresa
  assert.equal(dir.createCompany({ slug: 'tres', name: 'Tres', rhKey: '9999' }).red, '10.77.1.0/24');
  expectError(() => dir.deleteCompany('uno'), 404);
});

test('los equipos de una empresa dada de baja ya no pueden pedir su configuración', () => {
  const { dir } = setup();
  dir.createCompany({ slug: 'uno', name: 'Uno', rhKey: '1234' });
  const { deviceToken } = dir.enroll({ empresa: 'uno', clave: '1234', publicKey: pk(1), nombre: 'Tablet', rol: 'servidor' });
  dir.deleteCompany('uno');
  expectError(() => dir.config(deviceToken), 401);
});

test('companyInfo da el servidor de la empresa para la puerta pública y no inventa datos', () => {
  const { dir } = setup();
  dir.createCompany({ slug: 'uno', name: 'Uno', rhKey: '1234' });
  assert.deepEqual(dir.companyInfo('uno'), { empresa: 'uno', nombre: 'Uno', red: '10.77.1.0/24', servidor: null, equipos: [] });
  const { deviceToken } = dir.enroll({ empresa: 'uno', clave: '1234', publicKey: pk(1), nombre: 'Tablet', rol: 'servidor' });
  dir.setServer(deviceToken, { fingerprint: 'a'.repeat(64), port: 8443 });
  const info = dir.companyInfo('uno');
  assert.deepEqual(info.servidor, { address: '10.77.1.1', port: 8443, fingerprint: 'a'.repeat(64) });
  assert.equal(info.equipos.length, 1);
  assert.equal(info.equipos[0].rol, 'servidor');
  expectError(() => dir.companyInfo('nadie'), 404);
});
