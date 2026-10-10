// The folded sections' pure rules (lib/foldedSections.ts keeps them on the member's account).

/** Folded section ids, as one string ("page:section" each). */
export function parseFolded(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleFolded(folded: readonly string[], id: string, fold: boolean): string[] {
  const rest = folded.filter((x) => x !== id);
  return fold ? [...rest, id] : rest;
}
