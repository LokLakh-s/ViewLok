// Utilisateurs › Stockage (09/12/2026): the storage guard's state, where each member stands (what they hold, their quota
// and where it comes from), then the settings: the guard, how long media are kept, the default quota. They save through
// the settings API (read-modify-write); the rest is Quota/Storage (gateway/src/requests/storage-routes.ts). A brick may
// show its own members' card and add its settings (bricks/types.ts, StorageSection). Administrators only.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { brickStorage } from '@/bricks/installed';
import { t, type Key } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { adminFailure } from '@/lib/jellycrowd/admin/errors';
import { formatBytes } from '@/lib/jellycrowd/admin/quotas';
import { loadConfig } from '@/lib/jellycrowd/admin/settings/api';
import type { ConfigSnapshot } from '@/lib/jellycrowd/admin/settings/config';
import { storageGroups } from '@/lib/jellycrowd/admin/settings/fields';
import { fieldsIn } from '@/lib/jellycrowd/admin/settings/form';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import type { StorageDto, StorageMemberDto, StorageSpaceDto } from '@/lib/jellycrowd/admin/types';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Loading } from '../../kit';
import { colors, font, space } from '../../theme';
import { Badge } from '../controls';
import { DataTable, type Column } from '../server/DataTable';
import { AdminPage, LoadError, Refusal } from '../Shell';
import { ConfigForm, useConfigForm } from './ConfigForm';
import { SaveBar, SettingsCard } from './Frame';
import { useSave } from './useSave';

/** The bricks' part of the page: their settings, the members' card and the subtitle of the one that has them. */
const GROUPS = storageGroups(brickStorage);
const Members = brickStorage.find((b) => b.Members)?.Members ?? MembersCard;
const SUBTITLE: Key = brickStorage.find((b) => b.subtitle)?.subtitle ?? 'settings.storage.subtitle';

// Read at each render: the theme's colours change when the member switches theme (a constant kept the first theme's).
const line = () => ({ color: colors.text, fontSize: font.body, lineHeight: 22 });
const dim = () => ({ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 });

// ---- the guard

function SpaceCard({ space: s }: { space: StorageSpaceDto }) {
  const badge = !s.Enabled ? <Badge text={t('settings.storage.space.off')} />
    : !s.Readable ? <Badge text={t('settings.storage.space.unreadable')} tone="gold" />
      : s.Holding ? <Badge text={t('settings.storage.space.holding')} tone="danger" /> : <Badge text={t('settings.storage.space.ok')} tone="accent" />;
  return (
    <SettingsCard heading={t('settings.storage.space.title')}>
      {badge}
      {s.Readable ? (
        <View style={{ gap: space.xs }}>
          <Text style={line()}>{t('settings.storage.space.free', { free: formatBytes(s.FreeBytes), total: formatBytes(s.TotalBytes) })}</Text>
          <Text style={line()}>{t('settings.storage.space.reserved', { reserved: formatBytes(s.ReservedBytes) })}</Text>
          <Text style={line()}>{t('settings.storage.space.kept', { kept: formatBytes(s.ThresholdBytes), percent: s.FreePercent })}</Text>
        </View>
      ) : <Text style={dim()}>{t('settings.storage.space.unreadableHint')}</Text>}
      <Text style={dim()}>{t('settings.storage.space.hint')}</Text>
    </SettingsCard>
  );
}

// ---- the members

function MembersCard({ data }: { data: StorageDto }) {
  const columns: Column<StorageMemberDto>[] = [
    { id: 'name', header: t('settings.storage.members.name'), width: 180, grow: true, sort: (m) => m.Name,
      render: (m) => <Text style={line()} numberOfLines={1}>{m.Name}</Text> },
    { id: 'from', header: t('settings.storage.members.from'), width: 190, sort: (m) => m.Source,
      render: (m) => <Text style={dim()}>{t(`settings.storage.members.source.${m.Source}`)}</Text> },
    { id: 'used', header: t('settings.storage.members.used'), width: 190, sort: (m) => m.UsedBytes,
      render: (m) => <Text style={line()}>{m.Unlimited ? `${formatBytes(m.UsedBytes)} / ∞` : `${formatBytes(m.UsedBytes)} / ${formatBytes(m.QuotaBytes)}`}</Text> },
  ];
  return (
    <SettingsCard heading={t('settings.storage.members.title')} intro={t('settings.storage.members.intro')}>
      <DataTable label={t('settings.storage.members.title')} columns={columns} rows={data.Members} rowKey={(m) => m.UserId} rowLabel={(m) => m.Name}
        initialSort={{ id: 'name', desc: false }} empty={t('settings.storage.members.empty')} />
    </SettingsCard>
  );
}

// ---- the page

/** The page once the settings are read: the cards, then the settings' form and its save bar. */
function StoragePage({ snapshot, setSnapshot, reload }: { snapshot: ConfigSnapshot; setSnapshot(s: ConfigSnapshot): void; reload(): void }) {
  const storage = useAsync((signal) => adminApi.storage(jellyfin, signal), []);
  const saver = useSave((s) => { setSnapshot(s); storage.reload(); }, reload);
  const clear = useCallback(() => saver.setMessage(null), [saver.setMessage]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => fieldsIn(GROUPS, snapshot), [snapshot]);
  const form = useConfigForm(groups, snapshot, clear);
  const changes = form.result.changed.length;
  const invalid = Object.keys(form.result.errors).length > 0;
  if (storage.error && adminFailure(storage.error) === 'forbidden') return <Refusal />;
  return (
    <AdminPage title={t('admin.sections.users')} subtitle={t(SUBTITLE)} footer={(
      <SaveBar changes={changes} invalid={invalid} busy={saver.busy} message={saver.message}
        onSave={() => void saver.save(form.result.ops)} onDiscard={() => { form.discard(); saver.setMessage(null); }} />
    )}>
      {storage.error ? <LoadError error={storage.error} onRetry={storage.reload} />
        : !storage.data ? <Loading /> : (
          <>
            <SpaceCard space={storage.data.Space} />
            <Members data={storage.data} reload={storage.reload} />
          </>
        )}
      <ConfigForm groups={groups} form={form} />
    </AdminPage>
  );
}

export function StorageScreen() {
  const config = useAsync((signal) => loadConfig(settingsTransport, signal), []);
  const [snapshot, setSnapshot] = useState<ConfigSnapshot | null>(null);
  useEffect(() => { if (config.data) setSnapshot(config.data); }, [config.data]);
  if (config.error && adminFailure(config.error) === 'forbidden') return <Refusal />;
  if (snapshot) return <StoragePage snapshot={snapshot} setSnapshot={setSnapshot} reload={config.reload} />;
  return (
    <AdminPage title={t('admin.sections.users')} subtitle={t(SUBTITLE)}>
      {config.error ? <LoadError error={config.error} onRetry={config.reload} /> : <Loading />}
    </AdminPage>
  );
}
