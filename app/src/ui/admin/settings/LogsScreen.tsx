// "Journaux": JellyCrowd's activity log (Web/admin.js:1243-1318; LogsController GET Logs):
// free text (250 ms after the last key), category, level and member filters, the latest
// 200 entries, newest first. The member filter lists who appears in the latest 500.

import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { locale, t } from '@/i18n';
import { adminFailure } from '@/lib/jellycrowd/admin/errors';
import { LOG_CATEGORIES, LOG_LEVELS, logs, logUsers, type ActivityEntry, type LogFilters } from '@/lib/jellycrowd/admin/settings/api';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import { useAsync } from '@/lib/useAsync';
import { Loading } from '../../kit';
import { colors, font, radius, space, themed } from '../../theme';
import { SelectMenu, SmallButton } from '../controls';
import { AdminPage, Empty, LoadError, Refusal } from '../Shell';
import { Input } from './inputs';

const LEVEL_COLORS: Record<string, string> = themed(() => ({ info: colors.textDim, warning: colors.gold, error: colors.danger }));

const known = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v);

function LogRow({ entry }: { entry: ActivityEntry }) {
  const when = new Date(entry.Timestamp);
  const time = Number.isNaN(when.getTime()) ? entry.Timestamp : when.toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'medium' });
  const level = known(LOG_LEVELS, entry.Level) ? t(`settings.logs.levels.${entry.Level}`) : entry.Level;
  const category = known(LOG_CATEGORIES, entry.Category) ? t(`settings.logs.categories.${entry.Category}`) : entry.Category;
  const color = LEVEL_COLORS[entry.Level] ?? colors.textDim;
  return (
    <View role="listitem" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 2, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text style={{ color: colors.textDim, fontSize: font.small, minWidth: 150 }}>{time}</Text>
      <Text style={{ color, fontSize: font.small, fontWeight: '700', minWidth: 70 }}>{level}</Text>
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '600', minWidth: 110 }}>{category}</Text>
      {entry.User ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{entry.User}</Text> : null}
      <Text style={{ color: colors.text, fontSize: font.small + 1, lineHeight: 20, flexBasis: '100%' }}>{entry.Message}</Text>
    </View>
  );
}

export function LogsScreen() {
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState('');
  const [user, setUser] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebounced(term), 250);
    return () => clearTimeout(id);
  }, [term]);
  const filters: LogFilters = { term: debounced, category, level, user };
  const load = useAsync((signal) => logs(settingsTransport, filters, signal), [debounced, category, level, user]);
  const users = useAsync((signal) => logUsers(settingsTransport, signal).catch(() => [] as string[]), []);
  if (load.error && adminFailure(load.error) === 'forbidden') return <Refusal />;
  return (
    <AdminPage title={t('admin.sections.logs')} subtitle={t('settings.logs.subtitle')}
      actions={<SmallButton title={t('admin.common.refresh')} icon="refresh" onPress={load.reload} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, zIndex: 5 }}>
        <View style={{ flexGrow: 1, flexBasis: 220, maxWidth: 420 }}>
          <Input label={t('settings.logs.search')} placeholder={t('settings.logs.search')} value={term} onChangeText={setTerm} />
        </View>
        <SelectMenu label={t('settings.logs.category')} value={category} onChange={setCategory} placeholder={t('settings.logs.category')} minWidth={170}
          options={[{ value: '', label: t('settings.logs.allCategories') }, ...LOG_CATEGORIES.map((c) => ({ value: c, label: t(`settings.logs.categories.${c}`) }))]} />
        <SelectMenu label={t('settings.logs.level')} value={level} onChange={setLevel} placeholder={t('settings.logs.level')} minWidth={150}
          options={[{ value: '', label: t('settings.logs.allLevels') }, ...LOG_LEVELS.map((l) => ({ value: l, label: t(`settings.logs.levels.${l}`) }))]} />
        <SelectMenu label={t('settings.logs.user')} value={user} onChange={setUser} placeholder={t('settings.logs.user')} minWidth={180}
          options={[{ value: '', label: t('settings.logs.allUsers') }, ...(users.data ?? []).map((u) => ({ value: u, label: u }))]} />
      </View>
      {!load.data
        ? (load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />)
        : load.data.length === 0
          ? <Empty>{t('settings.logs.empty')}</Empty>
          : (
            <View style={{ gap: space.sm, opacity: load.loading ? 0.6 : 1 }}>
              <Text role="status" style={{ color: colors.textDim, fontSize: font.small }}>{t('settings.logs.count', { count: load.data.length })}</Text>
              <View role="list" aria-label={t('admin.sections.logs')}
                style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space.lg }}>
                {load.data.map((e) => <LogRow key={e.Id} entry={e} />)}
              </View>
            </View>
          )}
    </AdminPage>
  );
}
