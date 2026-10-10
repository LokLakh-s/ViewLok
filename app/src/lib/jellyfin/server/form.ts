// A Jellyfin settings page as a form: its fields over a configuration object, the draft as typed, and what a save
// changes. A field's key is a path into the configuration ("TrickplayOptions.Interval"). A save reads the
// configuration again and puts only the changed fields over it (applyChanges), so a setting changed elsewhere in the
// meantime is not overwritten - the configuration routes take the WHOLE object.

import type { Key } from '@/i18n';
import type { Config } from './types';

export interface Choice {
  value: string;
  /** A text to translate, or `text` as it is (a language's name from the server). */
  label?: Key;
  text?: string;
}

interface Base {
  key: string;
  label: Key;
  hint?: Key;
  /** Shown only when this holds for the draft (jellyfin-web's fields that follow another). Saved either way. */
  when?(draft: Draft): boolean;
}

export type FieldSpec = Base & (
  | { kind: 'check' }
  | { kind: 'text'; placeholder?: string; multiline?: boolean; mono?: boolean }
  /** A whole number; `empty`: what a blank field means (jellyfin-web's parseInt(value || '0')), else blank is wrong. */
  | { kind: 'int'; min?: number; max?: number; empty?: number }
  /**
   * A number with decimals; `scale`: the configuration holds it times this (Mbit/s shown, bit/s kept: 1e6); `empty`
   * may be null (a blank field: no value, as the server's optional numbers).
   */
  | { kind: 'number'; min?: number; max?: number; empty?: number | null; scale?: number }
  /**
   * One of a list; `options`: the list comes from the server (FormOptions[options]); `numeric`: kept as a number;
   * `choiceHints`: a line under the field for the choice made (what this mode does); `bool`: a yes or no shown as
   * two choices, "true" and "false" (jellyfin-web's "date added" choice).
   */
  | { kind: 'select'; choices?: readonly Choice[]; options?: string; numeric?: boolean; choiceHints?: Readonly<Record<string, Key>>; bool?: boolean }
  /** Several of a list, ticked (string[]); `shown`: the choices this draft offers (the decoders of the chosen hardware). */
  | { kind: 'flags'; choices?: readonly Choice[]; options?: string; shown?(value: string, draft: Draft): boolean }
  /** A list typed as text: comma-separated or one per line (string[]; `numeric`: whole numbers above 0, number[]). */
  | { kind: 'list'; separator: 'comma' | 'line'; placeholder?: string; numeric?: boolean }
  /** Shown, never saved (jellyfin-web's disabled fields: FFmpeg's path). */
  | { kind: 'readonly' }
  /** A path on the server, with its browser; `files`: a file may be picked (FFmpeg, a certificate). */
  | { kind: 'path'; files?: boolean }
  | { kind: 'secret' }
);

export interface FieldGroup {
  id: string;
  heading?: Key;
  intro?: Key;
  fields: readonly FieldSpec[];
  when?(draft: Draft): boolean;
}

/** Where a page's configuration comes from and goes back to (lib/jellyfin/server/sources.ts). */
export interface ConfigSource<T extends Config = Config> {
  load(signal?: AbortSignal): Promise<T>;
  save(config: T): Promise<void>;
}

/** What the server provides for `options` fields (languages, countries, devices…). */
export type FormOptions = Record<string, readonly Choice[]>;

export type DraftValue = string | boolean | string[];
export type Draft = Record<string, DraftValue>;

export interface FormPlan {
  /** The changed fields: path → the value to save. */
  changes: Record<string, unknown>;
  /** The fields whose text is not a valid value. */
  errors: Record<string, true>;
  count: number;
}

export const allFields = (groups: readonly FieldGroup[]) => groups.flatMap((g) => g.fields);

/** The value at a dotted path, or undefined. */
export function getPath(o: unknown, path: string): unknown {
  let node = o;
  for (const part of path.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/** A copy of `o` with `value` at `path` (the objects on the way copied, created if missing). */
export function setPath<T extends Config>(o: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const copy: Config = { ...o };
  copy[head!] = rest.length ? setPath(((o[head!] as Config | null) ?? {}) as Config, rest.join('.'), value) : value;
  return copy as T;
}

/** A number as typed in the interface's language ("12,5" in French). */
export function numberText(n: number, decimalComma: boolean): string {
  const s = String(Number.isInteger(n) ? n : Number(n.toPrecision(12)));
  return decimalComma ? s.replace('.', ',') : s;
}

function parseNumber(text: string, integer: boolean): number | null {
  const s = text.trim().replace(',', '.');
  if (!(integer ? /^-?\d+$/ : /^-?(\d+\.?\d*|\.\d+)$/).test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const listOf = (text: string, separator: 'comma' | 'line') =>
  text.split(separator === 'comma' ? ',' : '\n').map((x) => x.trim()).filter(Boolean);

/** A field's draft from the configuration. */
function draftValue(spec: FieldSpec, v: unknown, decimalComma: boolean): DraftValue {
  switch (spec.kind) {
    case 'check':
      return v === true;
    // The value a blank field stands for shows blank, as in jellyfin-web (0: "no limit", "automatic").
    case 'int':
      return typeof v === 'number' && v !== spec.empty ? String(v) : '';
    case 'number':
      return typeof v === 'number' && v !== spec.empty ? numberText(v / (spec.scale ?? 1), decimalComma) : '';
    case 'select':
      return spec.bool ? String(v === true) : v === null || v === undefined ? '' : String(v);
    case 'flags':
      return Array.isArray(v) ? v.map(String) : [];
    case 'list':
      return Array.isArray(v) ? v.map(String).join(spec.separator === 'comma' ? ', ' : '\n') : '';
    default:
      return v === null || v === undefined ? '' : String(v);
  }
}

export function draftOf(groups: readonly FieldGroup[], config: Config, decimalComma = false): Draft {
  const d: Draft = {};
  for (const spec of allFields(groups)) d[spec.key] = draftValue(spec, getPath(config, spec.key), decimalComma);
  return d;
}

/** The value a field's draft saves, or `undefined` when its text is wrong. */
function savedValue(spec: FieldSpec, v: DraftValue, before: unknown): unknown {
  switch (spec.kind) {
    case 'check':
      return v === true;
    case 'int':
    case 'number': {
      const text = String(v);
      if (!text.trim()) return spec.empty;
      const n = parseNumber(text, spec.kind === 'int');
      if (n === null || (spec.min !== undefined && n < spec.min) || (spec.max !== undefined && n > spec.max)) return undefined;
      return spec.kind === 'number' && spec.scale ? Math.round(n * spec.scale) : n;
    }
    case 'select':
      if (spec.bool) return String(v) === 'true';
      return spec.numeric ? (String(v) === '' ? null : Number(v)) : String(v) === '' && (before === null || before === undefined) ? before : String(v);
    case 'flags':
      return [...(v as string[])];
    case 'list': {
      const items = listOf(String(v), spec.separator);
      if (!spec.numeric) return items;
      return items.every((x) => /^\d+$/.test(x) && Number(x) > 0) ? items.map(Number) : undefined;
    }
    case 'readonly':
      return before;
    default:
      // A text left blank keeps "nothing" as the server wrote it (null or absent), not an empty string.
      return String(v) === '' && (before === null || before === undefined) ? before : String(v);
  }
}

function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i]);
  return a === b || ((a === null || a === undefined) && (b === null || b === undefined));
}

/** What a save would change, and what is wrong in the draft. */
export function planForm(groups: readonly FieldGroup[], config: Config, draft: Draft): FormPlan {
  const changes: Record<string, unknown> = {};
  const errors: Record<string, true> = {};
  for (const spec of allFields(groups)) {
    const before = getPath(config, spec.key);
    // A field this server's configuration does not have, left as it shows (blank, unticked): nothing to save, nothing
    // wrong - a field hidden for this hardware would otherwise count as a change, or block the save without a word.
    if (before === undefined && (draft[spec.key] === undefined || JSON.stringify(draft[spec.key]) === JSON.stringify(draftValue(spec, undefined, false)))) continue;
    const v = savedValue(spec, draft[spec.key] ?? draftValue(spec, before, false), before);
    if (v === undefined && spec.kind !== 'text' && spec.kind !== 'path' && spec.kind !== 'secret' && spec.kind !== 'select') {
      errors[spec.key] = true;
      continue;
    }
    if (!same(v, before)) changes[spec.key] = v;
  }
  return { changes, errors, count: Object.keys(changes).length };
}

/** The configuration read again, with the changes over it. */
export function applyChanges<T extends Config>(latest: T, changes: Record<string, unknown>): T {
  let next = latest;
  for (const [path, value] of Object.entries(changes)) next = setPath(next, path, value);
  return next;
}
