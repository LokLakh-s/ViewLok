// A fake SMTP server, plain text (no STARTTLS offered), AUTH PLAIN and LOGIN accepted: each
// message is recorded with its envelope, the credentials used and the raw DATA.

import { createServer, type Socket } from 'node:net';

export interface SmtpMessage {
  from: string;
  to: string[];
  /** "user:password" when the client authenticated. */
  auth: string | null;
  data: string;
}

export async function startFakeSmtp(options: { refuseAuth?: boolean } = {}) {
  const messages: SmtpMessage[] = [];
  const sockets = new Set<Socket>();

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    let buffer = '';
    let inData = false;
    let pendingLogin: 'user' | 'pass' | null = null;
    let loginUser = '';
    let current: SmtpMessage = { from: '', to: [], auth: null, data: '' };
    let auth: string | null = null;
    const reply = (line: string) => socket.write(`${line}\r\n`);
    reply('220 fake.smtp ESMTP');

    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          current.data = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          messages.push({ ...current, auth });
          current = { from: '', to: [], auth: null, data: '' };
          reply('250 2.0.0 queued');
          continue;
        }
        const nl = buffer.indexOf('\r\n');
        if (nl < 0) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (pendingLogin === 'user') {
          loginUser = Buffer.from(line, 'base64').toString();
          pendingLogin = 'pass';
          reply('334 UGFzc3dvcmQ6');
          continue;
        }
        if (pendingLogin === 'pass') {
          pendingLogin = null;
          if (options.refuseAuth) {
            reply('535 5.7.8 Authentication failed');
            continue;
          }
          auth = `${loginUser}:${Buffer.from(line, 'base64').toString()}`;
          reply('235 2.7.0 Authentication successful');
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-fake.smtp\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          if (options.refuseAuth) {
            reply('535 5.7.8 Authentication failed');
            continue;
          }
          const parts = Buffer.from(line.slice(11).trim(), 'base64').toString().split('\u0000');
          auth = `${parts[1]}:${parts[2]}`;
          reply('235 2.7.0 Authentication successful');
        } else if (upper.startsWith('AUTH LOGIN')) {
          pendingLogin = 'user';
          reply('334 VXNlcm5hbWU6');
        } else if (upper.startsWith('MAIL FROM:')) {
          current.from = /<([^>]*)>/.exec(line)?.[1] ?? '';
          reply('250 2.1.0 OK');
        } else if (upper.startsWith('RCPT TO:')) {
          current.to.push(/<([^>]*)>/.exec(line)?.[1] ?? '');
          reply('250 2.1.5 OK');
        } else if (upper === 'DATA') {
          inData = true;
          reply('354 End data with <CR><LF>.<CR><LF>');
        } else if (upper === 'QUIT') {
          reply('221 2.0.0 Bye');
          socket.end();
        } else if (upper === 'RSET' || upper === 'NOOP') {
          reply('250 OK');
        } else {
          reply('502 5.5.2 Command not implemented');
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    port: (server.address() as { port: number }).port,
    messages,
    async close(): Promise<void> {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export type FakeSmtp = Awaited<ReturnType<typeof startFakeSmtp>>;
