import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { buildMessage, createSmtpMailer } from './smtp.mjs';

test('el mensaje lleva asunto y cuerpo en UTF-8 y rechaza inyección de encabezados', () => {
  const raw = buildMessage({ from: 'RELO <no-responder@bitcomes.com>', to: 'a@x.mx', subject: 'Confirma tu correo ñ', text: 'Hola\r\n.\r\nacentos: áéí' }, () => new Date('2026-12-15T12:00:00Z'));
  assert.match(raw, /^From: RELO <no-responder@bitcomes\.com>\r\n/);
  assert.match(raw, /Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
  assert.match(raw, /Content-Transfer-Encoding: base64/);
  const body = raw.split('\r\n\r\n')[1];
  assert.equal(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8'), 'Hola\r\n.\r\nacentos: áéí');
  assert.throws(() => buildMessage({ from: 'a@x.mx', to: 'b@x.mx\r\nBcc: z@z.mx', subject: 's', text: 't' }), /no válido/);
});

function fakeServer(script) {
  const received = [];
  const server = net.createServer((socket) => {
    let buffer = ''; let inData = false;
    socket.write('220 fake ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index); buffer = buffer.slice(index + 2);
        if (inData) { if (line === '.') { inData = false; socket.write('250 queued\r\n'); } else received.push(['data', line]); continue; }
        received.push(['cmd', line]);
        if (line.startsWith('EHLO')) socket.write('250-fake\r\n250 AUTH LOGIN\r\n');
        else if (line === 'DATA') { inData = true; socket.write('354 go\r\n'); }
        else if (line === 'QUIT') { socket.write('221 bye\r\n'); socket.end(); }
        else if (script.reject && line.startsWith('RCPT')) socket.write('550 no such user\r\n');
        else if (line === Buffer.from('usuario').toString('base64')) socket.write('334 UGFzc3dvcmQ6\r\n');
        else if (line === Buffer.from('secreto').toString('base64')) socket.write('235 ok\r\n');
        else if (line === 'AUTH LOGIN') socket.write('334 VXNlcm5hbWU6\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, received, port: server.address().port })));
}

test('manda un correo siguiendo el diálogo SMTP con autenticación', async () => {
  const { server, received, port } = await fakeServer({});
  try {
    const mailer = createSmtpMailer({ host: '127.0.0.1', port, secure: false, user: 'usuario', pass: 'secreto', from: 'RELO <no-responder@bitcomes.com>' });
    await mailer.send({ to: 'dueño@x.mx', subject: 'Hola', text: 'Cuerpo' });
    const commands = received.filter((r) => r[0] === 'cmd').map((r) => r[1]);
    assert.deepEqual(commands.slice(1, 3), ['AUTH LOGIN', Buffer.from('usuario').toString('base64')]);
    assert.ok(commands.includes('MAIL FROM:<no-responder@bitcomes.com>'));
    assert.ok(commands.includes('RCPT TO:<dueño@x.mx>'));
    assert.equal(commands.at(-1), 'QUIT');
  } finally { server.close(); }
});

test('si el servidor rechaza al destinatario, el envío falla con el motivo', async () => {
  const { server, port } = await fakeServer({ reject: true });
  try {
    const mailer = createSmtpMailer({ host: '127.0.0.1', port, secure: false, user: 'usuario', pass: 'secreto', from: 'no-responder@bitcomes.com' });
    await assert.rejects(mailer.send({ to: 'x@x.mx', subject: 's', text: 't' }), /550/);
  } finally { server.close(); }
});
