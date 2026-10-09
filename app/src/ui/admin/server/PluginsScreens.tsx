// Extensions (the installed plugins and the repositories' catalogue, one list: installed, available or all, by
// category, searched), a plugin's page (install a version, enable, disable, update, uninstall, its settings, its
// history) and the repositories, as jellyfin-web 12.1 (src/apps/dashboard/routes/plugins/). A plugin's settings are
// its own page inside jellyfin-web (HTML and script the plugin serves): they open there (jellyfinWebUrl).
// Then Sauvegardes (routes/backups): create one, see its contents, restore it (the server stops, then comes back).

import { useMemo, useState } from 'react';
import { Image, Linking, Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { sessionStore } from '@/lib/auth/store';
import { jellyfinUrl, jellyfinWebUrl } from '@/lib/config';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { jellyfin } from '@/lib/jellyfin';
import { serverApi } from '@/lib/jellyfin/server/api';
import { dateTime } from '@/lib/jellyfin/server/dashboard';
import {
  PLUGIN_CATEGORIES, pluginDetails, pluginsApi, TRUSTED_REPO, type BackupManifest, type BackupOptions, type PluginCategory, type PluginDetails, type Repository, type VersionInfo,
} from '@/lib/jellyfin/server/plugins';
import { buildUrl } from '@/lib/jellyfin/urls';
import { useAsync } from '@/lib/useAsync';
import { Columns } from '../../Columns';
import { Modal } from '../../jellycrowd/member/Modal';
import { LinkBox } from '../../LinkBox';
import { Loading, type PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { SmallButton } from '../controls';
import { AdminPage, Empty, LoadError } from '../Shell';
import { CheckField, FieldFrame, Input } from '../settings/inputs';
import { Note } from './ServerForm';

/** jellyfin-web, where a plugin's own settings page lives. */
const pluginHref = (id: string) => `/admin/plugins/${encodeURIComponent(id)}` as Href;

type Status = 'installed' | 'available' | 'all';

function useCatalogue() {
  return useAsync(async (signal) => {
    const [plugins, packages, pages] = await Promise.all([
      pluginsApi.plugins(jellyfin, signal),
      // The catalogue may fail (a repository out of reach): the installed ones still show.
      pluginsApi.packages(jellyfin, signal).catch(() => []),
      pluginsApi.pages(jellyfin, signal).catch(() => []),
    ]);
    return pluginDetails(plugins ?? [], packages ?? [], pages ?? []);
  }, []);
}

/** The plugin's picture: the server's (behind the administrator's token) or the repository's, else an icon. */
function PluginImage({ plugin, size }: { plugin: PluginDetails; size: number }) {
  const token = sessionStore.token();
  const uri = plugin.hasImage && plugin.version && token
    ? buildUrl(jellyfinUrl(), `/Plugins/${plugin.id}/${plugin.version.version}/Image`, { ApiKey: token })
    : plugin.imageUrl;
  return (
    <View style={{ width: size * 16 / 9, height: size, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
      {uri ? <Image source={{ uri }} accessibilityIgnoresInvertColors style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        : <Ionicons name="extension-puzzle-outline" size={Math.round(size * 0.45)} color={colors.textDim} />}
    </View>
  );
}

const statusKey = (p: PluginDetails): Key => (p.status ? `server.plugins.statuses.${p.status === 'Superceded' ? 'Superseded' : p.status}` as Key : 'server.plugins.notInstalled');

function Badge({ text, tone }: { text: string; tone: 'ok' | 'warn' | 'dim' | 'accent' }) {
  const color = tone === 'ok' ? colors.accent : tone === 'warn' ? colors.gold : tone === 'accent' ? colors.accentText : colors.textDim;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: tone === 'accent' ? 0 : 1, borderColor: color, backgroundColor: tone === 'accent' ? colors.accent : 'transparent', alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: font.small - 1, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

function StatusBadge({ plugin }: { plugin: PluginDetails }) {
  const tone = !plugin.status ? 'dim' : plugin.status === 'Active' ? 'ok' : plugin.status === 'Disabled' ? 'dim' : 'warn';
  return <Badge text={t(statusKey(plugin))} tone={tone} />;
}

function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <View role="radiogroup" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} role="radio" aria-checked={on} onPress={() => onChange(o.value)}
            style={({ hovered }: PressState) => ({ paddingHorizontal: space.md, paddingVertical: 6, borderRadius: 999, borderWidth: 1,
              borderColor: on ? colors.accent : colors.border, backgroundColor: on ? colors.accent : hovered ? colors.surfaceHigh : 'transparent' })}>
            <Text style={{ color: on ? colors.accentText : colors.text, fontSize: font.small + 1, fontWeight: on ? '700' : '500' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const categoryLabel = (c: PluginCategory) => t(`server.plugins.categories.${c}`);

export function PluginsScreen() {
  const list = useCatalogue();
  const [status, setStatus] = useState<Status>('installed');
  const [category, setCategory] = useState<PluginCategory | 'any'>('any');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => (list.data ?? []).filter((p) =>
    (status === 'all' || (status === 'installed') === !!p.status)
    && (category === 'any' || p.category === category)
    && p.name.toLowerCase().includes(query.trim().toLowerCase())), [list.data, status, category, query]);
  const updates = (list.data ?? []).filter((p) => p.update).length;
  return (
    <AdminPage title={t('admin.sections.plugins')} subtitle={t('server.plugins.subtitle')}>
      {list.error ? <LoadError error={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : (
        <View style={{ gap: space.lg }}>
          <View style={{ gap: space.md }}>
            <View style={{ maxWidth: 420 }}>
              <Input label={t('server.plugins.search')} value={query} onChangeText={setQuery} placeholder={t('server.plugins.search')} />
            </View>
            <Chips<Status> label={t('server.plugins.statusLabel')} value={status} onChange={setStatus}
              options={(['installed', 'available', 'all'] as const).map((s) => ({ value: s, label: t(`server.plugins.filters.${s}`) }))} />
            <Chips<PluginCategory | 'any'> label={t('server.plugins.categoryLabel')} value={category} onChange={setCategory}
              options={[{ value: 'any' as const, label: t('server.plugins.anyCategory') }, ...PLUGIN_CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }))]} />
            {updates ? <Note text={t('server.plugins.updates', { count: updates })} /> : null}
          </View>
          {!shown.length ? <Empty>{t('server.plugins.none')}</Empty> : (
            <Columns min={300} max={4} gap={space.md} role="list" label={t('admin.sections.plugins')} style={{ alignItems: 'stretch' }}>
              {shown.map((p) => (
                <View key={p.id} role="listitem" style={{ flex: 1 }}>
                <LinkBox href={pluginHref(p.id)} label={p.name}
                  style={{ flex: 1, gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
                  hoverStyle={{ borderColor: colors.textDim }}>
                  <PluginImage plugin={p} size={96} />
                  <Text style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '800' }} numberOfLines={1}>{p.name}</Text>
                  <Text style={{ color: colors.textDim, fontSize: font.small }} numberOfLines={1}>
                    {[categoryLabel(p.category), p.version ? `v${p.version.version}` : null].filter(Boolean).join(' · ')}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    <StatusBadge plugin={p} />
                    {p.update ? <Badge text={t('server.plugins.updateTo', { version: p.update.version })} tone="accent" /> : null}
                  </View>
                </LinkBox>
                </View>
              ))}
            </Columns>
          )}
        </View>
      )}
    </AdminPage>
  );
}

/** A version of the history: its date, its notes, and a button to install it. */
function Revision({ version, current, busy, onInstall }: { version: VersionInfo; current: boolean; busy: boolean; onInstall(): void }) {
  return (
    <View role="listitem" style={{ gap: space.xs, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{version.version}</Text>
        {version.timestamp ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{dateTime(version.timestamp)}</Text> : null}
        {current ? <Badge text={t('server.plugins.installed')} tone="ok" /> : null}
        <View style={{ flex: 1 }} />
        {!current ? <SmallButton title={t('server.plugins.install')} icon="download-outline" busy={busy} label={t('server.plugins.installVersion', { version: version.version })} onPress={onInstall} /> : null}
      </View>
      <Text selectable style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{version.changelog?.trim() || t('server.plugins.noChangelog')}</Text>
    </View>
  );
}

export function PluginScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const list = useCatalogue();
  const plugin = list.data?.find((p) => p.id.replace(/-/g, '').toLowerCase() === String(id).replace(/-/g, '').toLowerCase()) ?? null;
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const { element, ask } = useConfirm();
  const run = async (key: string, done: Key, call: () => Promise<void>) => {
    setBusy(key);
    setNote(null);
    try {
      await call();
      setNote({ text: t(done), error: false });
      list.reload();
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    } finally {
      setBusy(null);
    }
  };
  const install = async (version: VersionInfo) => {
    if (!plugin) return;
    // Outside Jellyfin's own repository: jellyfin-web's warning first.
    if (!version.repositoryUrl?.startsWith(TRUSTED_REPO)
      && !(await ask({ title: t('server.plugins.trustTitle'), message: t('server.plugins.trust'), confirmLabel: t('server.plugins.install'), danger: true }))) return;
    await run(`install ${version.version}`, 'server.plugins.installedNote', () => pluginsApi.install(jellyfin, plugin.name, plugin.id, version));
  };
  const uninstall = async () => {
    if (!plugin?.version) return;
    if (!(await ask({ title: t('server.plugins.uninstall'), message: t('server.plugins.uninstallConfirm', { name: plugin.name }), confirmLabel: t('server.plugins.uninstall'), danger: true }))) return;
    await run('uninstall', 'server.plugins.uninstalledNote', () => pluginsApi.uninstall(jellyfin, plugin.id, plugin.version!.version));
  };
  const toggle = (on: boolean) => plugin?.version && void run('toggle', on ? 'server.plugins.enabledNote' : 'server.plugins.disabledNote',
    () => (on ? pluginsApi.enable : pluginsApi.disable)(jellyfin, plugin.id, plugin.version!.version));
  const settings = plugin?.settingsPage ? `${jellyfinWebUrl()}#/configurationpage?name=${encodeURIComponent(plugin.settingsPage)}` : null;
  return (
    <AdminPage title={plugin?.name ?? t('admin.sections.plugins')} subtitle={plugin ? categoryLabel(plugin.category) : undefined}>
      <LinkBox href={'/admin/plugins' as Href} style={{ alignSelf: 'flex-start' }}>
        <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '600' }}>‹ {t('admin.sections.plugins')}</Text>
      </LinkBox>
      {list.error ? <LoadError error={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : !plugin ? <Empty>{t('server.plugins.unknown')}</Empty> : (
        <View style={{ gap: space.lg }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
            <PluginImage plugin={plugin} size={150} />
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 320, gap: space.sm }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <StatusBadge plugin={plugin} />
                {plugin.update ? <Badge text={t('server.plugins.updateTo', { version: plugin.update.version })} tone="accent" /> : null}
              </View>
              <Text selectable style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{plugin.description || t('server.plugins.noDescription')}</Text>
              <View role="list" style={{ gap: 2 }}>
                {([
                  ['server.plugins.version', plugin.version?.version ?? '-'],
                  ['server.plugins.developer', plugin.owner ?? t('server.plugins.unknownOwner')],
                  ['server.plugins.repository', plugin.version?.repositoryName ?? (plugin.versions.length ? '-' : t('server.plugins.bundled'))],
                ] as const).map(([label, value]) => (
                  <Text key={label} role="listitem" style={{ color: colors.textDim, fontSize: font.small + 1 }}>
                    {t(label)} : <Text style={{ color: colors.text }}>{value}</Text>
                  </Text>
                ))}
              </View>
            </View>
          </View>
          {plugin.status === 'Restart' || note?.text === t('server.plugins.installedNote') ? <Note text={t('server.plugins.restartNeeded')} /> : null}
          {note ? <Note text={note.text} error={note.error} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            {!plugin.status && plugin.version ? (
              <SmallButton title={t('server.plugins.install')} kind="primary" icon="download-outline" busy={busy === `install ${plugin.version.version}`} onPress={() => void install(plugin.version!)} />
            ) : null}
            {plugin.update ? (
              <SmallButton title={t('server.plugins.updateTo', { version: plugin.update.version })} kind="primary" icon="arrow-up-circle-outline"
                busy={busy === `install ${plugin.update.version}`} onPress={() => void install(plugin.update!)} />
            ) : null}
            {settings ? (
              <SmallButton title={t('server.plugins.settings')} icon="open-outline" label={t('server.plugins.settingsLabel', { name: plugin.name })}
                onPress={() => (Platform.OS === 'web' ? window.open(settings, '_blank', 'noopener') : void Linking.openURL(settings))} />
            ) : null}
            {plugin.canUninstall ? <SmallButton title={t('server.plugins.uninstall')} kind="danger" icon="trash-outline" busy={busy === 'uninstall'} onPress={() => void uninstall()} /> : null}
          </View>
          {plugin.status && plugin.status !== 'Restart' ? (
            <CheckField label={t('server.plugins.enable')} hint={t('server.plugins.enableHint')} checked={plugin.enabled} onChange={(on) => toggle(on)} />
          ) : null}
          {plugin.versions.length ? (
            <View style={{ gap: space.xs }}>
              <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '700' }}>{t('server.plugins.history')}</Text>
              <View role="list">
                {plugin.versions.map((v) => (
                  <Revision key={v.version} version={v} current={!!plugin.status && v.version === plugin.version?.version}
                    busy={busy === `install ${v.version}`} onInstall={() => void install(v)} />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      )}
      {element}
    </AdminPage>
  );
}

export function RepositoriesScreen() {
  const repos = useAsync((signal) => pluginsApi.repositories(jellyfin, signal), []);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const { element, ask } = useConfirm();
  const save = async (list: Repository[], done: Key, vars?: Record<string, string>) => {
    try {
      await pluginsApi.saveRepositories(jellyfin, list);
      setNote({ text: t(done, vars), error: false });
      repos.reload();
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    }
  };
  const current = repos.data ?? [];
  const remove = async (r: Repository) => {
    if (!(await ask({ title: t('server.repositories.remove'), message: t('server.repositories.removeConfirm', { name: r.Name }), confirmLabel: t('server.repositories.remove'), danger: true }))) return;
    await save(current.filter((x) => x !== r), 'server.repositories.removed', { name: r.Name });
  };
  return (
    <AdminPage title={t('admin.sections.plugins')} subtitle={t('server.repositories.subtitle')}
      actions={<SmallButton title={t('server.repositories.add')} icon="add" kind="primary" onPress={() => setAdding(true)} />}>
      {note ? <Note text={note.text} error={note.error} /> : null}
      {repos.error ? <LoadError error={repos.error} onRetry={repos.reload} /> : !repos.data ? <Loading /> : !current.length ? <Empty>{t('server.repositories.none')}</Empty> : (
        <View role="list" style={{ gap: space.sm }}>
          {current.map((r) => (
            <View key={`${r.Name} ${r.Url}`} role="listitem" aria-label={r.Name}
              style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, gap: 2 }}>
                <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{r.Name}</Text>
                <Text selectable style={{ color: colors.textDim, fontSize: font.small, fontFamily: 'monospace' }}>{r.Url}</Text>
              </View>
              <CheckField label={t('server.repositories.enabled')} checked={r.Enabled}
                onChange={(Enabled) => void save(current.map((x) => (x === r ? { ...x, Enabled } : x)), Enabled ? 'server.repositories.enabledNote' : 'server.repositories.disabledNote', { name: r.Name })} />
              <SmallButton title="" icon="trash-outline" kind="danger" label={t('server.repositories.removeOf', { name: r.Name })} onPress={() => void remove(r)} />
            </View>
          ))}
        </View>
      )}
      {adding && <NewRepository onClose={() => setAdding(false)} onAdd={(r) => save([...current, r], 'server.repositories.added', { name: r.Name })} />}
      {element}
    </AdminPage>
  );
}

function NewRepository({ onClose, onAdd }: { onClose(): void; onAdd(r: Repository): Promise<void> }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const valid = name.trim() && /^https?:\/\/\S+$/i.test(url.trim());
  return (
    <Modal title={t('server.repositories.new')} onClose={onClose} closeLabel={t('admin.common.close')}>
      <FieldFrame label={t('server.repositories.name')}>
        <Input label={t('server.repositories.name')} value={name} onChangeText={setName} autoFocus />
      </FieldFrame>
      <FieldFrame label={t('server.repositories.url')} hint={t('server.repositories.urlHint')}>
        <Input label={t('server.repositories.url')} value={url} onChangeText={setUrl} mono placeholder="https://…/manifest.json" />
      </FieldFrame>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.repositories.add')} kind="primary" icon="add" disabled={!valid}
          onPress={() => { void onAdd({ Name: name.trim(), Url: url.trim(), Enabled: true }); onClose(); }} />
      </View>
    </Modal>
  );
}

// ---- Sauvegardes

const PARTS = ['Database', 'Metadata', 'Subtitles', 'Trickplay'] as const;

function NewBackup({ onClose, onCreate }: { onClose(): void; onCreate(o: BackupOptions): void }) {
  const [options, setOptions] = useState<BackupOptions>({ Database: true, Metadata: false, Subtitles: false, Trickplay: false });
  return (
    <Modal title={t('server.backups.create')} onClose={onClose} closeLabel={t('admin.common.close')}>
      <Text style={{ color: colors.textDim, fontSize: font.body, lineHeight: 22 }}>{t('server.backups.disclaimer')}</Text>
      <View style={{ gap: space.sm }}>
        {PARTS.map((part) => (
          // The database is always in it (jellyfin-web's box ticked and locked).
          <CheckField key={part} label={t(`server.backups.parts.${part}`)} checked={options[part]}
            onChange={(on) => part !== 'Database' && setOptions({ ...options, [part]: on })} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.backups.createButton')} kind="primary" icon="archive-outline" onPress={() => { onCreate(options); onClose(); }} />
      </View>
    </Modal>
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function BackupsScreen() {
  const backups = useAsync((signal) => pluginsApi.backups(jellyfin, signal), []);
  const [creating, setCreating] = useState(false);
  const [state, setState] = useState<{ busy: 'backup' | 'restore' | null; note: string | null; error: boolean }>({ busy: null, note: null, error: false });
  const { element, ask } = useConfirm();
  const create = async (options: BackupOptions) => {
    // Running tasks first: jellyfin-web's warning.
    const running = (await serverApi.tasks(jellyfin).catch(() => [])).filter((x) => x.State && x.State !== 'Idle').map((x) => x.Name ?? '');
    if (running.length && !(await ask({ title: t('server.backups.tasksTitle'), message: t('server.backups.tasks'), details: running.map((n) => `• ${n}`), confirmLabel: t('server.backups.createButton'), danger: true }))) return;
    setState({ busy: 'backup', note: t('server.backups.inProgress'), error: false });
    try {
      await pluginsApi.createBackup(jellyfin, options);
      setState({ busy: null, note: t('server.backups.created'), error: false });
      backups.reload();
    } catch (e) {
      setState({ busy: null, note: adminErrorMessage(e, true), error: true });
    }
  };
  const restore = async (b: BackupManifest) => {
    const confirm = t('server.backups.restoreWord');
    if (!(await ask({
      title: t('server.backups.restore'), message: t('server.backups.restoreWarning'), details: [t('server.backups.restoreVersion', { version: b.ServerVersion ?? '?' })],
      confirmLabel: t('server.backups.restore'), danger: true,
      typed: { expected: confirm, prompt: t('server.backups.restoreTypePrompt', { word: confirm }), inputLabel: t('server.backups.restoreTypeLabel') },
    }))) return;
    setState({ busy: 'restore', note: t('server.backups.restoring'), error: false });
    try {
      await pluginsApi.restoreBackup(jellyfin, b.Path);
    } catch (e) {
      setState({ busy: null, note: adminErrorMessage(e, true), error: true });
      return;
    }
    // The server stops to restore, then starts again: waited for, as jellyfin-web does.
    await sleep(5000);
    for (let i = 0; i < 120; i++) {
      try {
        await serverApi.ping(jellyfin);
        setState({ busy: null, note: t('server.backups.restored'), error: false });
        backups.reload();
        return;
      } catch {
        await sleep(5000);
      }
    }
    setState({ busy: null, note: t('server.backups.restoreSlow'), error: true });
  };
  const list = [...(backups.data ?? [])].sort((a, b) => (Date.parse(b.DateCreated ?? '') || 0) - (Date.parse(a.DateCreated ?? '') || 0));
  return (
    <AdminPage title={t('admin.sections.general')} subtitle={t('server.backups.subtitle')}
      actions={<SmallButton title={t('server.backups.create')} icon="add" kind="primary" busy={state.busy === 'backup'} disabled={!!state.busy} onPress={() => setCreating(true)} />}>
      {state.note ? <Note text={state.note} error={state.error} /> : null}
      {backups.error ? <LoadError error={backups.error} onRetry={backups.reload} /> : !backups.data ? <Loading /> : !list.length ? <Empty>{t('server.backups.none')}</Empty> : (
        <View role="list" style={{ gap: space.sm }}>
          {list.map((b) => {
            const parts = PARTS.filter((p) => b.Options?.[p]).map((p) => t(`server.backups.parts.${p}`));
            return (
              <View key={b.Path} role="listitem" aria-label={dateTime(b.DateCreated)}
                style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
                <Ionicons name="archive-outline" size={26} color={colors.accent} />
                <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, gap: 2 }}>
                  <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{dateTime(b.DateCreated)}</Text>
                  <Text style={{ color: colors.textDim, fontSize: font.small }}>
                    {[t('server.backups.serverVersion', { version: b.ServerVersion ?? '?' }), parts.join(', ')].filter(Boolean).join(' · ')}
                  </Text>
                  <Text selectable style={{ color: colors.textDim, fontSize: font.small - 1, fontFamily: 'monospace' }}>{b.Path}</Text>
                </View>
                <SmallButton title={t('server.backups.restore')} icon="refresh-outline" kind="danger" disabled={!!state.busy}
                  label={t('server.backups.restoreOf', { date: dateTime(b.DateCreated) })} onPress={() => void restore(b)} />
              </View>
            );
          })}
        </View>
      )}
      {creating && <NewBackup onClose={() => setCreating(false)} onCreate={(o) => void create(o)} />}
      {element}
    </AdminPage>
  );
}
