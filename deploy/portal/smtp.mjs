// Cliente SMTP mínimo (sin dependencias) para mandar los correos del portal desde Zoho u otro servidor.
import net from 'node:net';
import tls from 'node:tls';

const clean = (value) => {
  const text = String(value);
  if (/[\r\n\0]/.test(text)) throw new Error('Dato de correo no válido (salto de línea).');
  return text;
};
const addressOf = (value) => /<([^<>]+)>/.exec(value)?.[1] ?? value;

export function buildMessage({ from, to, subject, text }, now = () => new Date()) {
  const body = Buffer.from(String(text), 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd();
  return [
    `From: ${clean(from)}`,
    `To: ${clean(to)}`,
    `Subject: =?UTF-8?B?${Buffer.from(clean(subject), 'utf8').toString('base64')}?=`,
    `Date: ${now().toUTCString()}`,
    `Message-ID: <${Date.now().toString(36)}.${Math.random().toString(36).slice(2)}@relo-portal>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n');
}

export function createSmtpMailer({ host, port = 465, secure = true, user, pass, from, timeoutMs = 20_000 }) {
  function send({ to, subject, text }) {
    const message = buildMessage({ from, to, subject, text });
    const sender = addressOf(clean(from));
    const recipient = addressOf(clean(to));
    return new Promise((resolve, reject) => {
      const socket = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
      let buffer = ''; let pending = null; let done = false;
      const finish = (error) => { if (done) return; done = true; socket.destroy(); error ? reject(error) : resolve(); };
      socket.setTimeout(timeoutMs, () => finish(new Error('El servidor de correo no respondió a tiempo.')));
      socket.on('error', finish);
      socket.on('close', () => finish(new Error('El servidor de correo cerró la conexión.')));
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let index;
        while ((index = buffer.indexOf('\r\n')) >= 0) {
          const line = buffer.slice(0, index); buffer = buffer.slice(index + 2);
          if (/^\d{3}-/.test(line)) continue; // respuesta de varias líneas: espera la última
          const waiting = pending; pending = null;
          waiting?.(line);
        }
      });
      const reply = () => new Promise((ok) => { pending = ok; });
      const expect = async (prefix) => {
        const line = await reply();
        if (!line.startsWith(prefix)) throw new Error(`SMTP ${line}`);
      };
      const command = async (line, prefix) => { socket.write(`${line}\r\n`); await expect(prefix); };
      (async () => {
        await expect('220');
        await command('EHLO relo-portal', '250');
        if (user) {
          await command('AUTH LOGIN', '334');
          await command(Buffer.from(user).toString('base64'), '334');
          await command(Buffer.from(pass).toString('base64'), '235');
        }
        await command(`MAIL FROM:<${sender}>`, '250');
        await command(`RCPT TO:<${recipient}>`, '25');
        await command('DATA', '354');
        socket.write(`${message}\r\n.\r\n`);
        await expect('250');
        socket.write('QUIT\r\n');
        await reply().catch(() => {});
        finish();
      })().catch(finish);
    });
  }
  return { send };
}
