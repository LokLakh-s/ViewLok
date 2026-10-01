// Text with a little markup, as JellyCrowd writes it for people (the guide's HTML, the
// announcement's light markdown), turned into plain runs of styled text: nothing of it is
// ever put in the page as HTML.

/** One run of text with its style. */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** A link: http(s) only, mailto too where allowed. */
  href?: string;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', hellip: '…', mdash: '-', ndash: '–', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

const STYLE_TAGS: Record<string, keyof Omit<Run, 'text' | 'href'>> = { b: 'bold', strong: 'bold', i: 'italic', em: 'italic', u: 'underline', s: 'strike', del: 'strike' };

/**
 * Runs from a bit of HTML: <b>/<strong>, <i>/<em>, <u>, <s>/<del>, <a href>, <br> (a line
 * break); any other tag is dropped, its text kept; entities decoded.
 */
export function htmlRuns(html: string, o: { mailto?: boolean } = {}): Run[] {
  const runs: Run[] = [];
  const depth: Record<string, number> = { bold: 0, italic: 0, underline: 0, strike: 0 };
  let href: string | undefined;
  const push = (raw: string) => {
    const text = decodeEntities(raw);
    if (!text) return;
    const run: Run = { text };
    for (const k of ['bold', 'italic', 'underline', 'strike'] as const) if (depth[k]! > 0) run[k] = true;
    if (href) run.href = href;
    const last = runs[runs.length - 1];
    if (last && last.bold === run.bold && last.italic === run.italic && last.underline === run.underline && last.strike === run.strike && last.href === run.href) {
      last.text += text;
    } else runs.push(run);
  };
  const re = /<\s*(\/?)\s*([a-z0-9]+)([^>]*)>/gi;
  let at = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    push(html.slice(at, m.index));
    at = m.index + m[0].length;
    const closing = m[1] === '/';
    const tag = m[2]!.toLowerCase();
    const style = STYLE_TAGS[tag];
    if (style) depth[style] = Math.max(0, depth[style]! + (closing ? -1 : 1));
    else if (tag === 'br') push('\n');
    else if (tag === 'a') {
      if (closing) href = undefined;
      else {
        const target = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i.exec(m[3] ?? '');
        const url = decodeEntities(target?.[1] ?? target?.[2] ?? '');
        href = /^https?:\/\//i.test(url) || (o.mailto && /^mailto:/i.test(url)) ? url : undefined;
      }
    }
  }
  push(html.slice(at));
  return runs;
}

/** The plain text of some markup (labels, accessible names). */
export const runsText = (runs: readonly Run[]) => runs.map((r) => r.text).join('');
