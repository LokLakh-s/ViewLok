// The site's own brand (gateway: brand/site-routes.ts): GET /Brand for anyone, its pictures, the administrator's
// changes, kept in the mock. Default: a brand its administrator cannot set (a brand of its own), so nothing changes.
// `png` draws a picture of any size for the uploads (a plain one, its corners clear).

import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { Request, Route } from '@playwright/test';

type View = { Editable: boolean; Name?: string; Accent?: string; Pictures: Record<string, { Version: string; Width: number; Height: number }> };

export interface SiteBrandMock {
  view: View;
  /** Each picture's bytes, by kind (GET /Brand/Picture/<kind>). */
  bytes: Record<string, Buffer>;
  /** The administrator's changes: "set {…}", "picture <kind>", "remove <kind>". */
  calls: string[];
}

export function siteBrandMock(view: Partial<View> = {}, bytes: Record<string, Buffer> = {}): SiteBrandMock {
  const m: SiteBrandMock = { view: { Editable: false, Pictures: {}, ...view }, bytes: {}, calls: [] };
  for (const [kind, b] of Object.entries(bytes)) put(m, kind, b);
  return m;
}

/** A PNG's size, from its header. */
const sizeOf = (b: Buffer) => (b.subarray(1, 4).toString() === 'PNG' ? { Width: b.readUInt32BE(16), Height: b.readUInt32BE(20) } : { Width: 1920, Height: 1080 });

function put(m: SiteBrandMock, kind: string, b: Buffer) {
  m.bytes[kind] = b;
  m.view.Pictures[kind] = { Version: createHash('sha256').update(b).digest('hex').slice(0, 12), ...sizeOf(b) };
}

export async function siteBrandRoute(req: Request, sub: string, route: Route, m: SiteBrandMock, json: (body: unknown, status?: number) => Promise<void>): Promise<boolean> {
  if (sub !== '/Brand' && !sub.startsWith('/Brand/')) return false;
  const pic = /^\/Brand\/Picture\/([A-Za-z]+)(\/Remove)?$/.exec(sub);
  if (req.method() === 'GET') {
    if (sub === '/Brand') await json(m.view);
    else if (pic && !pic[2] && m.bytes[pic[1]!]) await route.fulfill({ status: 200, body: m.bytes[pic[1]!], contentType: 'image/png' });
    else await route.fulfill({ status: 404 });
    return true;
  }
  if (!m.view.Editable) {
    await json('This server\'s brand is fixed.', 403);
    return true;
  }
  if (sub === '/Brand') {
    const b = req.postDataJSON() as { Name: string | null; Accent: string | null };
    m.calls.push(`set ${JSON.stringify(b)}`);
    m.view = { Editable: true, Pictures: m.view.Pictures, ...(b.Name ? { Name: b.Name } : {}), ...(b.Accent ? { Accent: b.Accent } : {}) };
  } else if (pic && pic[2]) {
    m.calls.push(`remove ${pic[1]}`);
    delete m.bytes[pic[1]!];
    delete m.view.Pictures[pic[1]!];
  } else if (pic) {
    m.calls.push(`picture ${pic[1]}`);
    put(m, pic[1]!, Buffer.from((req.postDataJSON() as { Data: string }).Data, 'base64'));
  } else {
    await route.fulfill({ status: 404 });
    return true;
  }
  await json(m.view);
  return true;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
};

/** A `width` × `height` PNG in `hex`, a round in the middle (clear around it, as a logo). */
export function png(width: number, height: number, hex: string): Buffer {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const rows = Buffer.alloc((width * 4 + 1) * height);
  const radius = Math.min(width, height) / 2;
  for (let y = 0; y < height; y++) {
    const at = y * (width * 4 + 1);
    for (let x = 0; x < width; x++) {
      const inside = (x - width / 2) ** 2 + (y - height / 2) ** 2 <= radius ** 2 || width !== height;
      rows.set([r!, g!, b!, inside ? 255 : 0], at + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
