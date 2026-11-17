// The local LLM that translates subtitles (subtitles/translator.ts): Ollama's chat API (POST /api/chat)
// at the address set (OllamaUrl). One answer at a time, its shape forced by a JSON schema;
// thinking off. Neither the context length nor the keep-alive are sent: the server's own
// are kept, or the model would load again each time another of its users and the gateway take turns.

export class OllamaError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
    this.name = 'OllamaError';
  }
}

export interface ChatAnswer {
  content: string;
  /** Tokens written, and the seconds the server took (model loading included). */
  outTokens: number;
  seconds: number;
}

export type ChatFn = (o: { url: string; model: string; system: string; user: string; schema: Record<string, unknown> }) => Promise<ChatAnswer>;

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** One translation asked; two minutes at most (a batch takes ~16 s on the Quadro, ~7 s more to load the model). */
export function ollamaChat(fetchFn: FetchFn = fetch, timeoutMs = 120_000): ChatFn {
  return async ({ url, model, system, user, schema }) => {
    let res: Response;
    try {
      res = await fetchFn(`${url.replace(/\/+$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, think: false, format: schema, options: { temperature: 0.2 },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const e = err as Error & { cause?: { code?: string } };
      throw new OllamaError(e.name === 'TimeoutError' ? `no answer within ${timeoutMs} ms` : (e.cause?.code ?? e.message));
    }
    const text = await res.text().catch(() => '');
    if (!res.ok) throw new OllamaError(`HTTP ${res.status} ${text.slice(0, 120)}`, res.status);
    let answer: { message?: { content?: unknown }; eval_count?: unknown; total_duration?: unknown };
    try {
      answer = JSON.parse(text);
    } catch {
      throw new OllamaError('not JSON');
    }
    if (typeof answer.message?.content !== 'string') throw new OllamaError('no message');
    return {
      content: answer.message.content,
      outTokens: typeof answer.eval_count === 'number' ? answer.eval_count : 0,
      seconds: typeof answer.total_duration === 'number' ? answer.total_duration / 1e9 : 0,
    };
  };
}
