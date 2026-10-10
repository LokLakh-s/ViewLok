// A ready-made theme's name (ui/theme.ts, PRESETS): the brand's own bears the app's.

import { brand } from '@/brand';
import type { Key } from '@/i18n';

export const presetKey = (id: string) => `prefs.theme.presets.${id === brand.theme.id ? 'brand' : id}` as Key;
