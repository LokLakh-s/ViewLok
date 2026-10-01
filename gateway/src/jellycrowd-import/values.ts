// Reading JellyCrowd's values, whether they come from its JSON stores (System.Text.Json:
// PascalCase, enums as numbers, GUIDs with dashes, UTC times) or its XML configuration
// (XmlSerializer: everything as text, xsi:nil for null).

import { normalizeId } from '../jellyfin.js';

export const EMPTY_GUID = '00000000000000000000000000000000';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function obj(v: unknown): Record<string, unknown> | null {
  return isObject(v) ? v : null;
}

/** A GUID as ViewLok stores it (32 lowercase hex digits); null when absent or not a GUID. */
export function guid(v: unknown): string | null {
  return typeof v === 'string' ? normalizeId(v) : null;
}

/** A non-empty GUID, or null. */
export function realGuid(v: unknown): string | null {
  const id = guid(v);
  return id && id !== EMPTY_GUID ? id : null;
}

export function text(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export function optText(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** A boolean (JSON true/false or XML "true"/"false"); null when absent or not one. */
export function optBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (t === 'true') return true;
    if (t === 'false') return false;
  }
  return null;
}

export function bool(v: unknown, fallback: boolean): boolean {
  return optBool(v) ?? fallback;
}

/** An integer (JSON number or XML text); null when absent or not one. */
export function int(v: unknown): number | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? v : null;
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

export function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/**
 * A .NET DateTime as ISO 8601 UTC. JellyCrowd's times are UTC (3-jellyfin-donnees-reglages §4.1):
 * one written without a zone designator is read as UTC. Null when absent or unreadable.
 */
export function date(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  let s = v.trim();
  // .NET writes up to 7 fractional digits; keep 3.
  s = s.replace(/(\.\d{3})\d+/, '$1');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += 'Z';
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** A list (JSON array); anything else is empty. */
export function list(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** RequestStatus (JC/Models/RequestStatus.cs:6-27): stored as a number, accepted as a name. */
export function requestStatus(v: unknown): 'Pending' | 'Approved' | 'Denied' | 'Available' | null {
  const names = ['Pending', 'Approved', 'Denied', 'Available'] as const;
  const n = int(v);
  if (n !== null) return names[n] ?? null;
  return typeof v === 'string' ? (names.find((x) => x.toLowerCase() === v.trim().toLowerCase()) ?? null) : null;
}

/** AdaptiveTier (JC/Models/AdaptiveTier.cs): Floor = 0, Base = 1, Ceiling = 2. */
export function adaptiveTier(v: unknown): 'Floor' | 'Base' | 'Ceiling' | null {
  const names = ['Floor', 'Base', 'Ceiling'] as const;
  const n = int(v);
  if (n !== null) return names[n] ?? null;
  return typeof v === 'string' ? (names.find((x) => x.toLowerCase() === v.trim().toLowerCase()) ?? null) : null;
}

/** RequestPeriod (JC/Models/RequestPeriod.cs): Day = 0, Week = 1, Month = 2. */
export function requestPeriod(v: unknown): 'Day' | 'Week' | 'Month' | null {
  const names = ['Day', 'Week', 'Month'] as const;
  const n = int(v);
  if (n !== null) return names[n] ?? null;
  return typeof v === 'string' ? (names.find((x) => x.toLowerCase() === v.trim().toLowerCase()) ?? null) : null;
}
