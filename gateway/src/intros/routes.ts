// Intros/… and Settings/LocalIntros: the intros before a film or a first episode (intros/store.ts).
//   GET  /Settings/LocalIntros   anyone (the apps, before a playback): the switches and the videos that play
//   GET  /Intros/File/{id}       anyone: a video, by ranges; its id changes with its content, so it is kept for good
//   GET  /Intros                 an administrator: every video, and the limits
//   POST /Intros                 an administrator: a video, its bytes as the body (video/mp4 or video/webm), its name
//                                in X-Intro-Name (URI-encoded) and its length in X-Intro-Duration (seconds), both optional
//   POST /Intros/{id}            an administrator: { Enabled } and/or { Move: "up" | "down" }
//   POST /Intros/{id}/Remove     an administrator: the video and its file
// The administrator's answers are the whole list again, as GET /Intros gives it.

import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { body, field, message, notFound, ok } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { SettingsStore } from '../settings.js';
import { byteRange, INTRO_MAX_BYTES, INTRO_MAX_COUNT, type AddRefusal, type Intro, type IntroStore } from './store.js';

/** The bodies a video comes as; passed to the route as the request's stream, read there. */
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'];

const REFUSED: Record<AddRefusal, [number, string]> = {
  not_editable: [403, 'Intros need a data folder (DATA_DIR).'],
  full: [409, `At most ${INTRO_MAX_COUNT} intros are kept: remove one first.`],
  too_big: [413, `An intro is ${INTRO_MAX_BYTES / 1024 / 1024} MB at most.`],
  empty: [400, 'The video is empty.'],
  not_video: [415, 'An intro must be an MP4 or a WebM video.'],
};

const adminDto = (x: Intro) => ({
  Id: x.id, Name: x.name, Type: x.type, Size: x.size, DurationSeconds: x.durationSeconds, Enabled: x.enabled, AddedAt: x.addedAt,
});

function decoded(raw: string | string[] | undefined): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (!v) return null;
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

export function introRoutes(app: FastifyInstance, r: Router, o: { store: IntroStore; settings: SettingsStore; log: FastifyBaseLogger }): void {
  const { store, settings } = o;
  app.addContentTypeParser(VIDEO_TYPES, (_req, payload, done) => done(null, payload));

  const adminView = () => ({ Editable: store.editable, MaxBytes: INTRO_MAX_BYTES, MaxCount: INTRO_MAX_COUNT, Intros: store.all().map(adminDto) });

  r.getAnonymous('/Settings/LocalIntros', (_req, reply) => {
    const intros = store.playing();
    return ok(reply, {
      Enabled: settings.get('LocalIntrosEnabled') === true && intros.length > 0,
      OnMovies: settings.get('LocalIntrosOnMovies') === true,
      OnFirstEpisode: settings.get('LocalIntrosOnFirstEpisode') === true,
      NonSkippable: settings.get('LocalIntrosNonSkippable') === true,
      RandomizeSingle: settings.get('LocalIntrosRandomizeSingle') === true,
      Intros: intros.map((x) => ({ Id: x.id, Type: x.type, DurationSeconds: x.durationSeconds })),
    });
  });

  r.getAnonymous('/Intros/File/:id', (req, reply) => {
    const found = store.file((req.params as { id: string }).id);
    if (!found) return notFound(reply);
    const range = byteRange(req.headers.range, found.size);
    reply.header('accept-ranges', 'bytes').header('cache-control', 'public, max-age=31536000, immutable').header('x-content-type-options', 'nosniff').type(found.type);
    if (range === 'unsatisfiable') return reply.code(416).header('content-range', `bytes */${found.size}`).send();
    const { start, end } = range ?? { start: 0, end: found.size - 1 };
    if (range) reply.code(206).header('content-range', `bytes ${start}-${end}/${found.size}`);
    reply.header('content-length', String(end - start + 1));
    return reply.send(req.method === 'HEAD' ? '' : createReadStream(found.path, { start, end }));
  });

  r.get('/Intros', { access: 'admin' }, (_req, reply) => ok(reply, adminView()));

  r.post('/Intros', { access: 'admin', bodyLimit: INTRO_MAX_BYTES }, async (req, reply, caller) => {
    if (!(req.body instanceof Readable)) return message(reply, 415, REFUSED.not_video[1]);
    const declared = Number(req.headers['content-length']);
    const seconds = Number(decoded(req.headers['x-intro-duration']));
    const added = await store.add(req.body, {
      name: decoded(req.headers['x-intro-name']), durationSeconds: Number.isFinite(seconds) ? seconds : null, declared: Number.isFinite(declared) ? declared : null,
    });
    if (typeof added === 'string') {
      // The rest of a refused body is not read: the connection goes with it.
      if (!req.body.readableEnded) reply.header('connection', 'close');
      const [status, text] = REFUSED[added];
      return message(reply, status, text);
    }
    o.log.info({ by: caller.name, intro: added.id, size: added.size, type: added.type }, 'intro added');
    return ok(reply, adminView());
  });

  r.post('/Intros/:id', { access: 'admin' }, (req, reply, caller) => {
    const b = body(req) ?? {};
    const enabled = field(b, 'Enabled');
    const move = field(b, 'Move');
    if ((enabled !== undefined && typeof enabled !== 'boolean') || (move !== undefined && move !== 'up' && move !== 'down')) {
      return message(reply, 400, 'Enabled must be true or false, Move "up" or "down".');
    }
    const id = (req.params as { id: string }).id;
    const changed = store.update(id, { enabled: enabled as boolean | undefined, move: move as 'up' | 'down' | undefined });
    if (!changed) return notFound(reply);
    o.log.info({ by: caller.name, intro: id, enabled, move }, 'intro changed');
    return ok(reply, adminView());
  });

  r.post('/Intros/:id/Remove', { access: 'admin' }, (req, reply, caller) => {
    const id = (req.params as { id: string }).id;
    if (!store.remove(id)) return notFound(reply);
    o.log.info({ by: caller.name, intro: id }, 'intro removed');
    return ok(reply, adminView());
  });
}
