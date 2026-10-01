// A fake HTTP server standing for TMDB, Discord and the text channels' services: every request
// is recorded (method, path, query, headers, raw body); answers come from handlers matched on
// the path, 200 {} by default.

import { createServer, type IncomingHttpHeaders } from 'node:http';

export interface HttpRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  body: string;
}

export interface HttpAnswer {
  status?: number;
  json?: unknown;
  text?: string;
  /** Wait this long before answering. */
  delayMs?: number;
}

type Handler = (req: HttpRequest) => HttpAnswer | undefined;

export async function startFakeHttp() {
  const requests: HttpRequest[] = [];
  const handlers: { match: RegExp | string; handler: Handler }[] = [];

  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://fake');
      const recorded: HttpRequest = { method: req.method ?? '', path: url.pathname, query: url.searchParams, headers: req.headers, body };
      requests.push(recorded);
      let answer: HttpAnswer = {};
      for (const { match, handler } of [...handlers].reverse()) {
        const hit = typeof match === 'string' ? url.pathname === match : match.test(url.pathname);
        if (!hit) continue;
        const a = handler(recorded);
        if (a) {
          answer = a;
          break;
        }
      }
      const send = () => {
        res.statusCode = answer.status ?? 200;
        if (answer.text !== undefined) {
          res.setHeader('content-type', 'text/plain');
          res.end(answer.text);
        } else {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(answer.json ?? {}));
        }
      };
      if (answer.delayMs) setTimeout(send, answer.delayMs);
      else send();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  return {
    url,
    requests,
    /** Answers requests whose path matches (the last registered wins). */
    on(match: RegExp | string, handler: Handler | HttpAnswer): void {
      handlers.push({ match, handler: typeof handler === 'function' ? handler : () => handler });
    },
    /** The recorded requests on a path. */
    calls(match: RegExp | string): HttpRequest[] {
      return requests.filter((r) => (typeof match === 'string' ? r.path === match : match.test(r.path)));
    },
    reset(): void {
      requests.length = 0;
      handlers.length = 0;
    },
    async close(): Promise<void> {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export type FakeHttp = Awaited<ReturnType<typeof startFakeHttp>>;
