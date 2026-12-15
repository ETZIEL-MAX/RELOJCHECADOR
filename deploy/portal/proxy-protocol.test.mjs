import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPrivateAddress, parseProxyHeader } from './proxy-protocol.mjs';

const SIG = Buffer.from('0d0a0d0a000d0a515549540a', 'hex');
function v4(src, dst = [10, 0, 0, 1], sport = 51234, dport = 443, extra = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(src), Buffer.from(dst), Buffer.from([sport >> 8, sport & 255, dport >> 8, dport & 255]), extra]);
  return Buffer.concat([SIG, Buffer.from([0x21, 0x11, body.length >> 8, body.length & 255]), body]);
}

test('lee la IP real y dice cuántos bytes ocupa el encabezado', () => {
  const header = v4([203, 0, 113, 7]);
  const tls = Buffer.from('160301', 'hex');
  assert.deepEqual(parseProxyHeader(Buffer.concat([header, tls])), { ip: '203.0.113.7', length: header.length });
});

test('IPv6', () => {
  const src = Buffer.from('20010db8000000000000000000000001', 'hex');
  const body = Buffer.concat([src, Buffer.alloc(16), Buffer.from([0, 80, 1, 187])]);
  const header = Buffer.concat([SIG, Buffer.from([0x21, 0x21, 0, body.length]), body]);
  assert.equal(parseProxyHeader(header).ip, '2001:db8:0:0:0:0:0:1');
});

test('espera más datos si el encabezado llegó incompleto', () => {
  const header = v4([1, 2, 3, 4]);
  assert.deepEqual(parseProxyHeader(header.subarray(0, 10)), { needMore: true });
  assert.deepEqual(parseProxyHeader(header.subarray(0, header.length - 1)), { needMore: true });
});

test('una conexión directa (empieza con TLS) no trae encabezado', () => {
  assert.deepEqual(parseProxyHeader(Buffer.from('1603010200010001fc0303', 'hex')), { none: true });
});

test('ignora bytes extra TLV y respeta la longitud declarada', () => {
  const header = v4([9, 9, 9, 9], [1, 1, 1, 1], 1, 2, Buffer.from([1, 2, 3, 4, 5]));
  assert.deepEqual(parseProxyHeader(header), { ip: '9.9.9.9', length: header.length });
});

test('comando LOCAL (revisión de salud): sin IP, pero se consume el encabezado', () => {
  const header = Buffer.concat([SIG, Buffer.from([0x20, 0x00, 0, 0])]);
  assert.deepEqual(parseProxyHeader(header), { ip: null, length: header.length });
});

test('solo se confía en el encabezado si viene de una dirección privada', () => {
  for (const ok of ['172.17.0.2', '10.77.0.5', '127.0.0.1', '::1', '::ffff:172.18.0.3', '192.168.1.5']) assert.equal(isPrivateAddress(ok), true, ok);
  for (const bad of ['203.0.113.7', '8.8.8.8', '172.32.0.1', '', undefined]) assert.equal(isPrivateAddress(bad), false, String(bad));
});
