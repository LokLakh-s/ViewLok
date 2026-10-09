// Settings as the admin reads them: a setting's label, and what a conflict names (labels,
// members' and groups' names - never a value).

import { t, type Key } from '@/i18n';
import type { SettingsConflict } from './merge';

/** The bricks' words for settings: their own, or a core one's said otherwise. */
const brickTexts = new Map<string, { label?: Key; hint?: Key }>();

/** A brick's settings' labels and hints, by configuration key, as its module loads. */
export function addFieldTexts(texts: Readonly<Record<string, { label?: Key; hint?: Key }>>): void {
  for (const [key, text] of Object.entries(texts)) brickTexts.set(key, text);
}

/** A setting's label, by its configuration key (i18n settings.fields.*, or a brick's). */
export const fieldLabel = (key: string) => t(brickTexts.get(key)?.label ?? (`settings.fields.${key}` as Key));

/** A setting's hint (i18n settings.hints.*, or a brick's). */
export const fieldHint = (key: string) => t(brickTexts.get(key)?.hint ?? (`settings.hints.${key}` as Key));

export interface ConflictNamers {
  member?(id: string): string;
  group?(id: string): string;
}

export function conflictNames(conflicts: readonly SettingsConflict[], names: ConflictNamers = {}): string {
  const out = new Set<string>();
  for (const c of conflicts) {
    if (c.key === 'QuotaOverrides') out.add(c.userId && names.member ? names.member(c.userId) : t('settings.users.tabs.perUser'));
    else if (c.key === 'UserGroups') out.add(c.groupId && names.group ? names.group(c.groupId) : t('settings.users.tabs.groups'));
    else out.add(fieldLabel(c.key));
  }
  return [...out].join(', ');
}
