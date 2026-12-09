// Brand/… : the site's own brand (brand/site.ts). Read by anyone, the sign-in page first: GET /Brand and each picture
// (GET /Brand/Picture/<kind>?v=<version>, kept for good by the browser when its version is given). Changed by an
// administrator (Administration › Serveur › Marque): POST /Brand (the name, the colour), POST /Brand/Picture/<kind> (a
// picture, its bytes in base64: { Data }) and POST /Brand/Picture/<kind>/Remove.

import { body, field, message, notFound, ok } from '../api/http.js';
import type { Router } from '../api/router.js';
import { isPictureKind, PICTURE_BODY_LIMIT, type SiteBrand } from './site.js';

export function siteBrandRoutes(r: Router, site: SiteBrand, log: { info(o: object, m: string): void }): void {
  r.getAnonymous('/Brand', (_req, reply) => ok(reply, site.view()));

  r.getAnonymous('/Brand/Picture/:kind', (req, reply) => {
    const kind = (req.params as { kind: string }).kind;
    const found = isPictureKind(kind) ? site.picture(kind) : null;
    if (!found) return notFound(reply);
    const asked = (req.query as { v?: unknown }).v;
    return reply
      .header('cache-control', asked === found.version ? 'public, max-age=31536000, immutable' : 'no-cache')
      .header('x-content-type-options', 'nosniff')
      .type(found.type)
      .send(found.bytes);
  });

  r.post('/Brand', { access: 'admin' }, (req, reply, caller) => {
    const b = body(req) ?? {};
    const text = (key: string) => {
      const v = field(b, key);
      return v === undefined ? undefined : v === null || typeof v === 'string' ? v : 0;
    };
    const name = text('Name');
    const accent = text('Accent');
    if (name === 0 || accent === 0) return message(reply, 400, 'Name and Accent must be text, or null.');
    const why = site.setText({ name, accent });
    if (why) return message(reply, site.editable ? 400 : 403, why);
    log.info({ by: caller.name, name: site.view().Name, accent: site.view().Accent }, "the site's brand: name or colour changed");
    return ok(reply, site.view());
  });

  r.post('/Brand/Picture/:kind', { access: 'admin', bodyLimit: PICTURE_BODY_LIMIT }, (req, reply, caller) => {
    const kind = (req.params as { kind: string }).kind;
    if (!isPictureKind(kind)) return notFound(reply);
    const data = field(body(req), 'Data');
    if (typeof data !== 'string' || !data) return message(reply, 400, 'Data must be the picture, in base64.');
    const why = site.setPicture(kind, Buffer.from(data, 'base64'));
    if (why) return message(reply, site.editable ? 400 : 403, why);
    log.info({ by: caller.name, picture: kind }, "the site's brand: picture set");
    return ok(reply, site.view());
  });

  r.post('/Brand/Picture/:kind/Remove', { access: 'admin' }, (req, reply, caller) => {
    const kind = (req.params as { kind: string }).kind;
    if (!isPictureKind(kind)) return notFound(reply);
    const why = site.removePicture(kind);
    if (why) return message(reply, 403, why);
    log.info({ by: caller.name, picture: kind }, "the site's brand: picture removed");
    return ok(reply, site.view());
  });
}
