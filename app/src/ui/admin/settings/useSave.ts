// Saving settings from a screen: the read-modify-write (lib/.../settings/api.ts
// saveConfig), the bar's message, and what a conflict or a failure means. Never shows a
// value: a conflict names the settings, not what they hold.

import { useCallback, useState } from 'react';
import { t } from '@/i18n';
import { saveConfig, SettingsConflictError, SettingsRejectedError } from '@/lib/jellycrowd/admin/settings/api';
import type { ConfigSnapshot } from '@/lib/jellycrowd/admin/settings/config';
import { conflictNames, type ConflictNamers } from '@/lib/jellycrowd/admin/settings/labels';
import type { SettingsOp } from '@/lib/jellycrowd/admin/settings/merge';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import type { BarMessage } from './Frame';

export function useSave(onSaved: (snapshot: ConfigSnapshot) => void, onConflict: () => void, names?: ConflictNamers) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<BarMessage | null>(null);

  const save = useCallback(async (ops: readonly SettingsOp[], okText: string = t('settings.save.saved')): Promise<ConfigSnapshot | null> => {
    setBusy(true);
    setMessage(null);
    try {
      const next = await saveConfig(settingsTransport, ops);
      onSaved(next);
      setMessage({ text: okText, tone: 'ok' });
      return next;
    } catch (e) {
      if (e instanceof SettingsConflictError) {
        setMessage({ text: t('settings.save.conflict', { names: conflictNames(e.conflicts, names) }), tone: 'error' });
        onConflict();
      } else if (e instanceof SettingsRejectedError) {
        setMessage({ text: t('settings.save.rejected'), tone: 'error' });
      } else {
        setMessage({ text: adminErrorMessage(e), tone: 'error' });
      }
      return null;
    } finally {
      setBusy(false);
    }
  }, [onSaved, onConflict, names]);

  return { busy, message, setMessage, save };
}
