// A settings form, without React: what each field shows (its draft, a string for a
// number so the admin can type), how a draft becomes a configuration value (with
// JellyCrowd's own conversions, Web/admin.js cfgForm), what is invalid, and the
// operations a save sends (./merge.ts). Only fields whose draft changed produce one: an
// untouched field is never written, so its value on the server stays whatever it is.

import { currentLang, type Key } from '@/i18n';
import type { ConfigKey, ConfigSnapshot, DrawerLink, PluginConfiguration } from './config';
import { isSecretKey } from './config';
import { isRedacted, sameValue, type SettingsOp } from './merge';

export const GIB = 1024 ** 3;

/**
 * A secret's draft: kept as the server has it, replaced by a new value, or cleared. A
 * replacement left empty changes nothing (only "Effacer" clears).
 */
export type SecretDraft = { mode: 'keep' } | { mode: 'replace'; value: string } | { mode: 'clear' };

/** One row of the drawer links' editor. */
export interface LinkDraft {
  name: string;
  url: string;
  icon: string;
  newTab: boolean;
}

export type DraftValue = boolean | string | SecretDraft | LinkDraft[];
export type Draft = Record<string, DraftValue>;

/** A choice of a drop-down: an i18n key, or a fixed text (a product name). */
export interface Choice {
  value: string;
  label?: Key;
  text?: string;
  /** Offered only when the server has this setting (ViewLok's server has no "webhook" nor "script" backend). */
  requires?: string;
}

/** The two groups of boxes of which one at least stays ticked (Web/admin.js:415, 422). */
export type AtLeastOne = 'mediaTypes' | 'granularity';

export type FieldSpec =
  | { kind: 'check'; key: ConfigKey; hint?: boolean; atLeastOne?: AtLeastOne; confirmOn?: boolean }
  | { kind: 'text'; key: ConfigKey; hint?: boolean; placeholder?: string; trim?: boolean; emptyAs?: string }
  | { kind: 'area'; key: ConfigKey; hint?: boolean; placeholder?: string; code?: boolean }
  | { kind: 'int'; key: ConfigKey; hint?: boolean; min?: number; max?: number; unit?: Key }
  | { kind: 'gib'; key: ConfigKey; hint?: boolean }
  | { kind: 'select'; key: ConfigKey; hint?: boolean; choices: Choice[]; trim?: boolean }
  | { kind: 'color'; key: ConfigKey; hint?: boolean; trim?: boolean }
  | { kind: 'secret'; key: ConfigKey; hint?: boolean; multiline?: boolean; placeholder?: string }
  | { kind: 'image'; key: ConfigKey; hint?: boolean }
  | { kind: 'genres'; key: 'AutoApproveGenres'; hint?: boolean }
  | { kind: 'links'; key: 'BrandingDrawerLinks'; hint?: boolean }
  /** `none`: the words of an empty choice (a setting that may stay unset). */
  | { kind: 'servarr'; key: ConfigKey; hint?: boolean; service: 'radarr' | 'sonarr'; resource: 'root' | 'quality' | 'language'; none?: Key };

/** A block of fields under a heading; `when` hides it (its drafts still save, as JellyCrowd's hidden blocks do). */
export interface FieldGroup {
  id: string;
  heading?: Key;
  intro?: Key;
  fields: FieldSpec[];
  when?(draft: Draft): boolean;
}

/** A number for an input: "5", "1,5" in French. */
export function formatNumber(n: number): string {
  const text = String(Math.round(n * 1000) / 1000);
  return currentLang() === 'fr' ? text.replace('.', ',') : text;
}

/** A non-negative decimal typed with a comma or a point; null when it is not one. */
export function parseDecimal(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

export function parseInteger(text: string): number | null {
  const t = text.trim();
  return /^\d+$/.test(t) ? Number(t) : null;
}

/** The draft of a field, from the configuration as loaded. */
export function draftOf(spec: FieldSpec, snapshot: ConfigSnapshot): DraftValue {
  const v = snapshot[spec.key];
  switch (spec.kind) {
    case 'check': return v === true;
    case 'int': return String(typeof v === 'number' ? v : 0);
    case 'gib': return formatNumber((typeof v === 'number' ? v : 0) / GIB);
    case 'secret': return { mode: 'keep' };
    case 'genres': return Array.isArray(v) ? (v as string[]).join(', ') : '';
    case 'links': return Array.isArray(v) ? (v as DrawerLink[]).map((l) => ({ name: l.Name ?? '', url: l.Url ?? '', icon: l.Icon ?? '', newTab: l.NewTab === true })) : [];
    case 'servarr': return v === undefined || v === null ? '' : String(v);
    default: return typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v);
  }
}

/**
 * The fields the server has: ViewLok's server leaves out the settings that stay JellyCrowd's
 * (segments, jellyfin-web's look) or have no use there (docs/sortie-jellycrowd/3-…, §5). A block
 * left without a field goes; so does a choice whose setting the server lacks.
 */
export function fieldsIn(groups: readonly FieldGroup[], snapshot: ConfigSnapshot): FieldGroup[] {
  const offered = (f: FieldSpec): FieldSpec => (f.kind === 'select' ? { ...f, choices: f.choices.filter((c) => !c.requires || c.requires in snapshot) } : f);
  return groups
    .map((g) => ({ ...g, fields: g.fields.filter((f) => f.key in snapshot).map(offered) }))
    .filter((g) => g.fields.length > 0);
}

export function initialDraft(groups: readonly FieldGroup[], snapshot: ConfigSnapshot): Draft {
  const draft: Draft = {};
  for (const g of groups) for (const f of g.fields) draft[f.key] = draftOf(f, snapshot);
  return draft;
}

export const sameDraft = (a: DraftValue | undefined, b: DraftValue | undefined) => sameValue(a, b);

export type Converted = { ok: true; value: unknown } | { ok: false; error: Key; params?: Record<string, number> };

/** A draft as the configuration value JellyCrowd would save, or why it cannot be one. */
export function valueOf(spec: FieldSpec, draft: DraftValue): Converted {
  switch (spec.kind) {
    case 'check': return { ok: true, value: draft === true };
    case 'int': {
      const n = parseInteger(String(draft));
      if (n === null) return { ok: false, error: 'settings.errors.integer' };
      if ((spec.min !== undefined && n < spec.min) || (spec.max !== undefined && n > spec.max)) {
        return { ok: false, error: 'settings.errors.range', params: { min: spec.min ?? 0, max: spec.max ?? Number.MAX_SAFE_INTEGER } };
      }
      return { ok: true, value: n };
    }
    case 'gib': {
      const n = parseDecimal(String(draft));
      return n === null ? { ok: false, error: 'settings.errors.number' } : { ok: true, value: Math.round(n * GIB) };
    }
    case 'secret': {
      const d = draft as SecretDraft;
      // A kept secret is no change (isChanged): there is no value to give.
      if (d.mode === 'keep') return { ok: true, value: undefined };
      if (d.mode === 'clear') return { ok: true, value: '' };
      return { ok: true, value: spec.multiline ? d.value.replace(/\r\n/g, '\n').trim() : d.value.trim() };
    }
    case 'genres':
      return { ok: true, value: String(draft).split(',').map((g) => g.trim()).filter(Boolean) };
    case 'links':
      // A link needs a label and an address (Web/admin.js:1936-1950).
      return {
        ok: true,
        value: (draft as LinkDraft[])
          .map((l) => ({ Name: l.name.trim(), Url: l.url.trim(), Icon: l.icon.trim(), NewTab: l.newTab }))
          .filter((l) => l.Name && l.Url),
      };
    case 'servarr':
      if (spec.resource === 'root') return { ok: true, value: String(draft) };
      return { ok: true, value: parseInt(String(draft) || '0', 10) || 0 };
    case 'text': {
      const text = spec.trim ? String(draft).trim() : String(draft);
      return { ok: true, value: text || spec.emptyAs || '' };
    }
    case 'color':
    case 'select':
      return { ok: true, value: spec.trim ? String(draft).trim() : String(draft) };
    case 'image':
      return { ok: true, value: String(draft).trim() };
    default:
      return { ok: true, value: String(draft) };
  }
}

/** Whether a field's draft differs from what was loaded (a kept secret never does). */
export function isChanged(spec: FieldSpec, initial: Draft, draft: Draft): boolean {
  if (spec.kind === 'secret') {
    const d = draft[spec.key] as SecretDraft;
    return d.mode === 'clear' || (d.mode === 'replace' && d.value.trim() !== '');
  }
  return !sameDraft(initial[spec.key], draft[spec.key]);
}

export interface FormResult {
  ops: SettingsOp[];
  /** Field → the reason it cannot be saved. */
  errors: Record<string, { error: Key; params?: Record<string, number> }>;
  /** The settings that will be written. */
  changed: ConfigKey[];
}

/** The operations of a save, and the fields that block it. */
export function formOps(groups: readonly FieldGroup[], snapshot: ConfigSnapshot, initial: Draft, draft: Draft): FormResult {
  const result: FormResult = { ops: [], errors: {}, changed: [] };
  for (const g of groups) {
    for (const spec of g.fields) {
      if (!isChanged(spec, initial, draft)) continue;
      const converted = valueOf(spec, draft[spec.key]!);
      if (!converted.ok) {
        result.errors[spec.key] = { error: converted.error, params: converted.params };
        continue;
      }
      const from = snapshot[spec.key];
      if (isSecretKey(spec.key)) {
        // Clearing a secret that is not set changes nothing.
        if (isRedacted(from) && !from.set && converted.value === '') continue;
      } else if (sameValue(converted.value, from)) {
        continue;
      }
      result.ops.push({ kind: 'set', key: spec.key, from, to: converted.value });
      result.changed.push(spec.key);
    }
  }
  return result;
}

/**
 * A box of a group that must keep one ticked: unticking the last one is refused (null),
 * as JellyCrowd puts it back (Web/admin.js:923-933).
 */
export function tickWithin(groups: readonly FieldGroup[], draft: Draft, key: ConfigKey, checked: boolean): Draft | null {
  const spec = groups.flatMap((g) => g.fields).find((f) => f.key === key);
  const next = { ...draft, [key]: checked };
  if (!checked && spec?.kind === 'check' && spec.atLeastOne) {
    const peers = groups.flatMap((g) => g.fields).filter((f) => f.kind === 'check' && f.atLeastOne === spec.atLeastOne);
    if (!peers.some((f) => next[f.key] === true)) return null;
  }
  return next;
}

/** The value of a setting the form shows (to decide what is visible). */
export const draftFlag = (draft: Draft, key: keyof PluginConfiguration) => draft[key] === true;
