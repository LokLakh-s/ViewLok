// A small XML reader for the one XML file ViewLok reads: JellyCrowd's configuration, as .NET's
// XmlSerializer writes it (Jellyfin's plugins/configurations/Jellyfin.Plugin.JellyCrowd.xml).
// Elements, attributes, text with the five named entities and character references,
// comments, CDATA, the XML declaration. No DTD, no namespaces beyond their prefixes.

export interface XmlElement {
  name: string;
  attributes: Record<string, string>;
  children: XmlElement[];
  text: string;
}

export class XmlError extends Error {
  constructor(message: string, readonly offset: number) {
    super(`${message} (at character ${offset})`);
    this.name = 'XmlError';
  }
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(text: string, offset: number): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, ref: string) => {
    if (ref.startsWith('#x')) return String.fromCodePoint(parseInt(ref.slice(2), 16));
    if (ref.startsWith('#')) return String.fromCodePoint(parseInt(ref.slice(1), 10));
    const named = ENTITIES[ref];
    if (named === undefined) throw new XmlError(`unknown entity ${whole}`, offset);
    return named;
  });
}

/** Parses a document; resolves with its root element. */
export function parseXml(source: string): XmlElement {
  let i = 0;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  const src = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;

  const skipTo = (marker: string, what: string) => {
    const end = src.indexOf(marker, i);
    if (end < 0) throw new XmlError(`unterminated ${what}`, i);
    const content = src.slice(i, end);
    i = end + marker.length;
    return content;
  };

  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const textEnd = lt < 0 ? src.length : lt;
    if (textEnd > i) {
      const text = src.slice(i, textEnd);
      if (stack.length > 0) stack[stack.length - 1]!.text += decode(text, i);
      else if (text.trim()) throw new XmlError('text outside the root element', i);
      i = textEnd;
      continue;
    }
    if (src.startsWith('<?', i)) {
      i += 2;
      skipTo('?>', 'declaration');
    } else if (src.startsWith('<!--', i)) {
      i += 4;
      skipTo('-->', 'comment');
    } else if (src.startsWith('<![CDATA[', i)) {
      i += 9;
      const data = skipTo(']]>', 'CDATA section');
      if (stack.length === 0) throw new XmlError('CDATA outside the root element', i);
      stack[stack.length - 1]!.text += data;
    } else if (src.startsWith('<!', i)) {
      throw new XmlError('document type declarations are not supported', i);
    } else if (src.startsWith('</', i)) {
      const start = i;
      i += 2;
      const name = skipTo('>', 'end tag').trim();
      const open = stack.pop();
      if (!open || open.name !== name) throw new XmlError(`unexpected </${name}>`, start);
    } else {
      const start = i;
      i += 1;
      const raw = skipTo('>', 'start tag');
      const selfClosing = raw.endsWith('/');
      const body = selfClosing ? raw.slice(0, -1) : raw;
      const match = /^\s*([^\s/>]+)([\s\S]*)$/.exec(body);
      if (!match) throw new XmlError('malformed start tag', start);
      const element: XmlElement = { name: match[1]!, attributes: {}, children: [], text: '' };
      const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let rest = match[2]!;
      for (let m = attrRe.exec(rest); m; m = attrRe.exec(rest)) element.attributes[m[1]!] = decode(m[2] ?? m[3] ?? '', start);
      rest = rest.replace(attrRe, '');
      if (rest.trim()) throw new XmlError('malformed attributes', start);
      if (stack.length > 0) stack[stack.length - 1]!.children.push(element);
      else if (root) throw new XmlError('a second root element', start);
      else root = element;
      if (!selfClosing) stack.push(element);
    }
  }
  if (stack.length > 0) throw new XmlError(`<${stack[stack.length - 1]!.name}> is not closed`, src.length);
  if (!root) throw new XmlError('no root element', 0);
  return root;
}

/** The local name of an element or attribute (without its prefix). */
export const localName = (name: string) => name.slice(name.indexOf(':') + 1);

/** Whether an element is xsi:nil="true" (XmlSerializer's null). */
export const isNil = (el: XmlElement) =>
  Object.entries(el.attributes).some(([k, v]) => localName(k) === 'nil' && v.trim() === 'true');
