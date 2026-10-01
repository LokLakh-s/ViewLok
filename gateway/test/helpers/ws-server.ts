// The server side of a WebSocket (RFC 6455), as small as tests need: the handshake, text
// frames both ways, close, ping. Node has a WebSocket client but no server.

import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export interface WsConnection {
  /** The upgrade request (its headers: Authorization…). */
  request: IncomingMessage;
  send(text: string): void;
  close(code?: number): void;
  /** Cuts the TCP connection without a closing handshake. */
  destroy(): void;
  onMessage(listener: (text: string) => void): void;
  onClose(listener: () => void): void;
  readonly open: boolean;
}

function frame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | opcode, len])
    : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 0xff])
      : (() => {
        const b = Buffer.alloc(10);
        b[0] = 0x80 | opcode;
        b[1] = 127;
        b.writeBigUInt64BE(BigInt(len), 2);
        return b;
      })();
  return Buffer.concat([head, payload]);
}

/** Refuses an upgrade with an HTTP status. */
export function refuseUpgrade(socket: Duplex, status: number, reason: string): void {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Completes the handshake of an 'upgrade' event and returns the connection. */
export function acceptUpgrade(request: IncomingMessage, socket: Duplex): WsConnection {
  const key = String(request.headers['sec-websocket-key'] ?? '');
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);

  const messageListeners: ((text: string) => void)[] = [];
  const closeListeners: (() => void)[] = [];
  let open = true;
  let buffer = Buffer.alloc(0);

  const finish = () => {
    if (!open) return;
    open = false;
    for (const l of closeListeners) l();
  };

  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (buffer.length < 2) return;
      const opcode = buffer[0]! & 0x0f;
      const masked = (buffer[1]! & 0x80) !== 0;
      let len = buffer[1]! & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buffer.subarray(offset + maskLen, offset + maskLen + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i]! ^= mask[i % 4]!;
      buffer = buffer.subarray(offset + maskLen + len);
      if (opcode === 0x1) for (const l of messageListeners) l(payload.toString('utf8'));
      else if (opcode === 0x8) {
        if (open) socket.end(frame(0x8, payload.subarray(0, 2)));
        finish();
        return;
      } else if (opcode === 0x9) socket.write(frame(0xa, payload));
    }
  });
  socket.on('close', finish);
  socket.on('error', finish);

  return {
    request,
    get open() {
      return open;
    },
    send(text) {
      if (open) socket.write(frame(0x1, Buffer.from(text, 'utf8')));
    },
    close(code = 1000) {
      if (!open) return;
      const b = Buffer.alloc(2);
      b.writeUInt16BE(code);
      socket.end(frame(0x8, b));
      finish();
    },
    destroy() {
      socket.destroy();
      finish();
    },
    onMessage(l) {
      messageListeners.push(l);
    },
    onClose(l) {
      closeListeners.push(l);
    },
  };
}
