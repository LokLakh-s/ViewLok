// "Demander automatiquement la saison suivante" (JellyCrowd 1.6: Web/requests.js, loadAutoSeason), in the settings of
// « Mes médias » (« Mes demandes » before 22/10/2026) while ViewLok's server answers: the member's switch, shown only
// when the administrator offers it, with the number of episodes left that triggers it. The page asks first (the hook),
// then shows the switch only when there is one.

import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import { jellycrowd } from '@/lib/jellycrowd';
import { viewingApi, type AutoNextSeasonDto } from '@/lib/jellycrowd/viewing';
import { space } from '../../theme';
import { Message, Toggle } from './Fields';

/** The member's switch: null while unknown, or not offered (or `enabled` false: a child). */
export function useAutoSeason(enabled: boolean) {
  const [state, setState] = useState<AutoNextSeasonDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const on = enabled;
  useEffect(() => {
    if (!on) return undefined;
    const controller = new AbortController();
    viewingApi.autoNextSeason(jellycrowd, controller.signal).then(setState, () => setState(null));
    return () => controller.abort();
  }, [on]);

  const change = async (value: boolean) => {
    if (!state) return;
    setBusy(true);
    setFailed(false);
    setState({ ...state, Enabled: value });
    try {
      await viewingApi.setAutoNextSeason(jellycrowd, value);
    } catch {
      setState({ ...state, Enabled: !value });
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return { state: on && state?.Available ? state : null, busy, failed, change };
}

export type AutoSeason = ReturnType<typeof useAutoSeason>;

export function AutoSeasonToggle({ auto }: { auto: AutoSeason }) {
  if (!auto.state) return null;
  return (
    <View style={{ gap: space.xs }}>
      <Toggle label={t('member.viewing.autoSeason')} hint={t('member.viewing.autoSeasonHint', { count: auto.state.EpisodesLeft })} value={auto.state.Enabled}
        disabled={auto.busy} onChange={(v) => void auto.change(v)} />
      <Message text={auto.failed ? t('member.viewing.autoSeasonFailed') : null} tone="error" />
    </View>
  );
}
