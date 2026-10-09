// Bibliothèques → Bibliothèques, as jellyfin-web 12.1 (src/apps/dashboard/routes/libraries, features/libraries,
// components/mediaLibraryCreator, mediaLibraryEditor): the libraries as cards (their picture, kind, folders, a scan in
// progress), "Ajouter une bibliothèque" (kind, name, folders, options), and each one's "Gérer la bibliothèque"
// (folders added or removed at once, options saved over the ones read again), "Renommer", "Modifier les images",
// "Scanner la bibliothèque", "Supprimer". Followed while a scan runs.

import { useMemo, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { jellyfinUrl } from '@/lib/config';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { jellyfin } from '@/lib/jellyfin';
import { serverApi } from '@/lib/jellyfin/server/api';
import { applyChanges, type ConfigSource, type FormOptions } from '@/lib/jellyfin/server/form';
import { COLLECTION_TYPES, librariesApi, type AvailableOptions, type CollectionType, type VirtualFolder } from '@/lib/jellyfin/server/libraries';
import {
  delimitersIn, delimitersOut, imageOptionsOf, libraryGroups, newLibraryOptions, pluginLists, withPluginLists,
} from '@/lib/jellyfin/server/libraryOptions';
import type { Config } from '@/lib/jellyfin/server/types';
import { buildUrl } from '@/lib/jellyfin/urls';
import { useAsync } from '@/lib/useAsync';
import { Modal } from '../../jellycrowd/member/Modal';
import { Columns } from '../../Columns';
import { Loading, type PressState } from '../../kit';
import { LinkBox } from '../../LinkBox';
import { Menu, MenuItem, useMenu } from '../../Menu';
import { colors, font, radius, space } from '../../theme';
import { ImageEditor } from '../../item/admin/ImageEditor';
import { RefreshDialog } from '../../item/admin/RefreshDialog';
import { useConfirm } from '../ConfirmDialog';
import { SelectMenu, SmallButton } from '../controls';
import { AdminPage, Empty, LoadError } from '../Shell';
import { SaveBar } from '../settings/Frame';
import { FieldFrame, Input } from '../settings/inputs';
import { DirectoryBrowser } from './DirectoryBrowser';
import { LibraryOptionsEditor, type PluginState } from './LibraryOptionsEditor';
import { Note, useServerForm } from './ServerForm';
import { usePoll } from './usePoll';

const libraryHref = (id: string) => `/admin/libraries/${encodeURIComponent(id)}` as Href;
const typeLabel = (type: CollectionType | null | undefined) => t(`server.libraries.kinds.${type || 'mixed'}` as Key);

/** The server's choices for the editor: languages, countries, subtitle languages (populateLanguages / populateCountries). */
async function loadChoices(signal: AbortSignal): Promise<FormOptions> {
  const [cultures, countries] = await Promise.all([serverApi.cultures(jellyfin, signal), serverApi.countries(jellyfin, signal)]);
  const named = [...cultures].filter((c) => c.DisplayName).sort((a, b) => (a.DisplayName ?? '').localeCompare(b.DisplayName ?? ''));
  return {
    languages: [{ value: '', text: '' }, ...named.filter((c) => c.TwoLetterISOLanguageName).map((c) => ({ value: c.TwoLetterISOLanguageName!, text: c.DisplayName! }))],
    countries: [{ value: '', text: '' }, ...[...countries].filter((c) => c.TwoLetterISORegionName && c.DisplayName)
      .sort((a, b) => (a.DisplayName ?? '').localeCompare(b.DisplayName ?? '')).map((c) => ({ value: c.TwoLetterISORegionName!, text: c.DisplayName! }))],
    subtitleLanguages: named.filter((c) => c.ThreeLetterISOLanguageName).map((c) => ({ value: c.ThreeLetterISOLanguageName!.toLowerCase(), text: c.DisplayName! })),
  };
}

const samePlugins = (a: PluginState, b: PluginState) => JSON.stringify(a) === JSON.stringify(b);
const pluginsOf = (options: Config, available: AvailableOptions): PluginState => ({ lists: pluginLists(options, available), images: imageOptionsOf(options, available) });

/** A list of folders: each with its way out, and one more picked in the server's folders. */
function Folders({ paths, onAdd, onRemove, busy }: { paths: string[]; onAdd(path: string): void; onRemove(path: string): void; busy?: boolean }) {
  const [browsing, setBrowsing] = useState(false);
  return (
    <View style={{ gap: space.sm }}>
      <View role="list" aria-label={t('server.libraries.folders')} style={{ gap: 4 }}>
        {paths.length === 0 ? <Text style={{ color: colors.textDim, fontSize: font.small + 1 }}>{t('server.libraries.noFolder')}</Text> : null}
        {paths.map((p) => (
          <View key={p} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: radius.sm, backgroundColor: colors.bg,
            borderWidth: 1, borderColor: colors.border }}>
            <Ionicons name="folder-outline" size={18} color={colors.textDim} />
            <Text selectable style={{ flex: 1, color: colors.text, fontFamily: 'monospace', fontSize: font.small + 1 }}>{p}</Text>
            <SmallButton title="" icon="trash-outline" kind="danger" disabled={busy} label={t('server.libraries.removeFolderOf', { path: p })} onPress={() => onRemove(p)} />
          </View>
        ))}
      </View>
      <View style={{ alignItems: 'flex-start' }}>
        <SmallButton title={t('server.libraries.addFolder')} icon="add" disabled={busy} onPress={() => setBrowsing(true)} />
      </View>
      {browsing && <DirectoryBrowser title={t('server.libraries.addFolder')} initial="" onPick={(p) => { if (p) onAdd(p); }} onClose={() => setBrowsing(false)} />}
    </View>
  );
}

// ---- Ajouter une bibliothèque

const noSource: ConfigSource = { load: async () => ({}), save: async () => {} };

function NewLibraryDialog({ onClose, onAdded }: { onClose(): void; onAdded(name: string): void }) {
  const [type, setType] = useState<CollectionType | ''>('');
  const [name, setName] = useState('');
  const [paths, setPaths] = useState<string[]>([]);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const loaded = useAsync(async (signal) => {
    if (!type) return null;
    const [available, choices] = await Promise.all([librariesApi.available(jellyfin, type === 'mixed' ? '' : type, true, signal), loadChoices(signal)]);
    return { available, choices };
  }, [type]);
  return (
    <Modal title={t('server.libraries.add')} onClose={onClose} closeLabel={t('admin.common.close')} width={760}>
      <FieldFrame label={t('server.libraries.kind')}>
        <View style={{ alignSelf: 'flex-start' }}>
          <SelectMenu label={t('server.libraries.kind')} value={type} placeholder={t('settings.choices.choose')} minWidth={260}
            options={COLLECTION_TYPES.map((c) => ({ value: c, label: typeLabel(c) }))}
            onChange={(v) => { setType(v as CollectionType); if (!name.trim()) setName(typeLabel(v as CollectionType)); }} />
        </View>
      </FieldFrame>
      <FieldFrame label={t('server.libraries.name')}>
        <Input label={t('server.libraries.name')} value={name} onChangeText={setName} />
      </FieldFrame>
      <FieldFrame label={t('server.libraries.folders')}>
        <Folders paths={paths} onAdd={(p) => setPaths((list) => (list.includes(p) ? list : [...list, p]))} onRemove={(p) => setPaths((list) => list.filter((x) => x !== p))} />
      </FieldFrame>
      {type && loaded.data ? (
        <NewLibraryOptions key={type} type={type} available={loaded.data.available} choices={loaded.data.choices} busy={state.busy}
          onCancel={onClose}
          onAdd={async (options) => {
            if (!name.trim()) { setState({ busy: false, error: t('server.libraries.nameMissing') }); return; }
            if (!paths.length) { setState({ busy: false, error: t('server.libraries.folderMissing') }); return; }
            setState({ busy: true, error: null });
            try {
              await librariesApi.add(jellyfin, name.trim(), type, paths, options);
              onAdded(name.trim());
              onClose();
            } catch (e) {
              setState({ busy: false, error: adminErrorMessage(e, true) });
            }
          }} />
      ) : type && loaded.error ? <LoadError error={loaded.error} onRetry={loaded.reload} /> : type ? <Loading /> : null}
      {state.error ? <Note text={state.error} error /> : null}
    </Modal>
  );
}

function NewLibraryOptions({ type, available, choices, busy, onCancel, onAdd }: {
  type: CollectionType; available: AvailableOptions; choices: FormOptions; busy: boolean; onCancel(): void; onAdd(options: Config): void;
}) {
  const base = useMemo(() => delimitersIn(newLibraryOptions(available)), [available]);
  const groups = useMemo(() => libraryGroups(type === 'mixed' ? '' : type), [type]);
  const form = useServerForm(groups, base, noSource);
  const [plugins, setPlugins] = useState<PluginState>(() => pluginsOf(base, available));
  const options = () => withPluginLists(delimitersOut(applyChanges(base, form.plan.changes)), plugins.lists, plugins.images, available);
  return (
    <View style={{ gap: space.lg }}>
      <LibraryOptionsEditor groups={groups} form={form} options={choices} plugins={plugins} onPlugins={setPlugins} available={available} />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onCancel} />
        <SmallButton title={t('server.libraries.addButton')} kind="primary" icon="add" busy={busy}
          disabled={Object.keys(form.plan.errors).length > 0} onPress={() => onAdd(options())} />
      </View>
    </View>
  );
}

// ---- the list

function RenameDialog({ library, onClose, onDone }: { library: VirtualFolder; onClose(): void; onDone(): void }) {
  const [name, setName] = useState(library.Name);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const save = async () => {
    setState({ busy: true, error: null });
    try {
      await librariesApi.rename(jellyfin, library.Name, name.trim());
      onDone();
      onClose();
    } catch (e) {
      setState({ busy: false, error: adminErrorMessage(e, true) });
    }
  };
  return (
    <Modal title={t('server.libraries.renameTitle', { name: library.Name })} onClose={onClose} closeLabel={t('admin.common.close')}>
      <FieldFrame label={t('server.libraries.newName')} hint={t('server.libraries.renameHint')}>
        <Input label={t('server.libraries.newName')} value={name} onChangeText={setName} autoFocus />
      </FieldFrame>
      {state.error ? <Note text={state.error} error /> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.libraries.rename')} kind="primary" icon="checkmark" busy={state.busy} disabled={!name.trim() || name.trim() === library.Name}
          onPress={() => void save()} />
      </View>
    </Modal>
  );
}

type Dialog = { kind: 'rename' | 'images' | 'scan'; library: VirtualFolder } | null;

function LibraryCard({ library, onDialog, onRemove }: { library: VirtualFolder; onDialog(d: Dialog): void; onRemove(l: VirtualFolder): void }) {
  const menu = useMenu();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const image = buildUrl(jellyfinUrl(), `/Items/${encodeURIComponent(library.PrimaryImageItemId || library.ItemId)}/Images/Primary`, { maxWidth: 480, quality: 90 });
  const scanning = library.RefreshStatus === 'Active';
  const label = t('server.libraries.actionsOf', { name: library.Name });
  return (
    <View role="group" aria-label={library.Name}
      style={{ borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' }}>
      <LinkBox href={libraryHref(library.ItemId)} label={t('server.libraries.manageOf', { name: library.Name })}>
        <View style={{ aspectRatio: 16 / 9, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
          {failed ? <Ionicons name="folder-open-outline" size={40} color={colors.textDim} />
            : <Image source={{ uri: image }} onError={() => setFailed(true)} resizeMode="cover" accessibilityIgnoresInvertColors style={{ width: '100%', height: '100%' }} />}
        </View>
      </LinkBox>
      <View style={{ padding: space.md, gap: space.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{library.Name}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.small }}>{typeLabel(library.CollectionType)}</Text>
          </View>
          <View ref={menu.trigger} collapsable={false}>
            <Pressable accessibilityRole="button" accessibilityLabel={label} aria-haspopup="menu" onPress={menu.show} hitSlop={6}
              style={({ hovered, pressed }: PressState) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
                backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
            </Pressable>
            <Menu open={menu.open} anchor={menu.anchor} label={label} title={library.Name} onClose={menu.hide}>
              <MenuItem icon="settings-outline" label={t('server.libraries.manage')} onPress={() => { menu.hide(); router.push(libraryHref(library.ItemId)); }} />
              <MenuItem icon="create-outline" label={t('server.libraries.rename')} onPress={() => { menu.hide(); onDialog({ kind: 'rename', library }); }} />
              <MenuItem icon="images-outline" label={t('server.libraries.editImages')} onPress={() => { menu.hide(); onDialog({ kind: 'images', library }); }} />
              <MenuItem icon="refresh" label={t('server.libraries.scan')} onPress={() => { menu.hide(); onDialog({ kind: 'scan', library }); }} />
              <MenuItem icon="trash-outline" danger label={t('server.libraries.remove')} onPress={() => { menu.hide(); onRemove(library); }} />
            </Menu>
          </View>
        </View>
        {(library.Locations ?? []).map((p) => <Text key={p} numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small, fontFamily: 'monospace' }}>{p}</Text>)}
        {scanning ? (
          <View style={{ gap: 2 }}>
            <View role="progressbar" aria-label={t('server.libraries.scanning', { name: library.Name })} aria-valuenow={Math.round(library.RefreshProgress ?? 0)}
              aria-valuemin={0} aria-valuemax={100} style={{ height: 4, borderRadius: 2, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(2, library.RefreshProgress ?? 0)}%`, height: 4, backgroundColor: colors.accent }} />
            </View>
            <Text style={{ color: colors.textDim, fontSize: font.small - 1 }}>{t('server.libraries.scanProgress', { percent: Math.round(library.RefreshProgress ?? 0) })}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function LibrariesScreen() {
  const libraries = usePoll((signal) => librariesApi.list(jellyfin, signal), (d) => (d?.some((l) => l.RefreshStatus === 'Active') ? 3000 : 30_000));
  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [scanAll, setScanAll] = useState(false);
  const { element, ask } = useConfirm();
  const remove = async (l: VirtualFolder) => {
    if (!(await ask({ title: t('server.libraries.removeTitle'), message: t('server.libraries.removeConfirm', { name: l.Name }), details: l.Locations ?? [],
      confirmLabel: t('server.libraries.remove'), danger: true }))) return;
    try {
      await librariesApi.remove(jellyfin, l.Name);
      setNote({ text: t('server.libraries.removed', { name: l.Name }), error: false });
      libraries.reload();
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    }
  };
  const scanEverything = async () => {
    setScanAll(true);
    try {
      await serverApi.scanAll(jellyfin);
      setNote({ text: t('server.dashboard.scanStarted'), error: false });
      libraries.reload();
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    } finally {
      setScanAll(false);
    }
  };
  return (
    <AdminPage title={t('admin.sections.libraries')}
      actions={(
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <SmallButton title={t('server.libraries.add')} icon="add" kind="primary" onPress={() => setAdding(true)} />
          <SmallButton title={t('server.dashboard.scanAll')} icon="refresh" busy={scanAll} onPress={() => void scanEverything()} />
        </View>
      )}>
      {note ? <Note text={note.text} error={note.error} /> : null}
      {libraries.error && !libraries.data ? <LoadError error={libraries.error} onRetry={libraries.reload} />
        : !libraries.data ? <Loading />
        : libraries.data.length === 0 ? <Empty>{t('server.libraries.none')}</Empty>
        : (
          <Columns min={260} max={4} gap={space.md}>
            {libraries.data.map((l) => <LibraryCard key={l.ItemId} library={l} onDialog={setDialog} onRemove={(x) => void remove(x)} />)}
          </Columns>
        )}
      {adding && <NewLibraryDialog onClose={() => setAdding(false)} onAdded={(name) => { setNote({ text: t('server.libraries.added', { name }), error: false }); libraries.reload(); }} />}
      {dialog?.kind === 'rename' && <RenameDialog library={dialog.library} onClose={() => setDialog(null)} onDone={libraries.reload} />}
      {dialog?.kind === 'images' && <ImageEditor itemId={dialog.library.ItemId} title={dialog.library.Name} onClose={() => { setDialog(null); libraries.reload(); }} />}
      {dialog?.kind === 'scan' && (
        <RefreshDialog itemId={dialog.library.ItemId} title={dialog.library.Name} onClose={() => setDialog(null)}
          onDone={(text) => { setNote({ text, error: false }); libraries.reload(); }} />
      )}
      {element}
    </AdminPage>
  );
}

// ---- Gérer la bibliothèque

export function LibraryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const itemId = String(id ?? '');
  const loaded = useAsync(async (signal) => {
    const libraries = await librariesApi.list(jellyfin, signal);
    const library = libraries.find((l) => l.ItemId === itemId);
    if (!library) return { library: null };
    const type = library.CollectionType ?? '';
    const [available, choices] = await Promise.all([librariesApi.available(jellyfin, type === 'mixed' ? '' : type, false, signal), loadChoices(signal)]);
    return { library, available, choices };
  }, [itemId]);
  if (!loaded.data) {
    return <AdminPage title={t('admin.sections.libraries')}>{loaded.error ? <LoadError error={loaded.error} onRetry={loaded.reload} /> : <Loading />}</AdminPage>;
  }
  if (!loaded.data.library || !loaded.data.available || !loaded.data.choices) {
    return <AdminPage title={t('admin.sections.libraries')}><Empty>{t('server.libraries.gone')}</Empty></AdminPage>;
  }
  return <LoadedLibrary key={loaded.data.library.ItemId} library={loaded.data.library} available={loaded.data.available} choices={loaded.data.choices} />;
}

function LoadedLibrary({ library, available, choices }: { library: VirtualFolder; available: AvailableOptions; choices: FormOptions }) {
  const type = library.CollectionType ?? '';
  const groups = useMemo(() => libraryGroups(type === 'mixed' ? '' : type), [type]);
  const base = useMemo(() => delimitersIn(library.LibraryOptions ?? {}), [library]);
  const initialPlugins = useMemo(() => pluginsOf(library.LibraryOptions ?? {}, available), [library, available]);
  const [plugins, setPlugins] = useState<PluginState>(initialPlugins);
  const pluginsRef = useRef(plugins);
  pluginsRef.current = plugins;
  const [paths, setPaths] = useState<string[]>(library.Locations ?? []);
  const [folderBusy, setFolderBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const { element, ask } = useConfirm();
  // The options read again before a save (another administrator may have changed them), the lists put back in.
  const source = useMemo<ConfigSource>(() => ({
    load: async (signal) => delimitersIn((await librariesApi.list(jellyfin, signal)).find((l) => l.ItemId === library.ItemId)?.LibraryOptions ?? {}),
    save: async (next) => {
      const p = pluginsRef.current;
      await librariesApi.saveOptions(jellyfin, library.ItemId, withPluginLists(delimitersOut(next), p.lists, p.images, available));
    },
  }), [library.ItemId, available]);
  const form = useServerForm(groups, base, source);
  const [savedPlugins, setSavedPlugins] = useState<PluginState>(initialPlugins);
  const pluginChanges = samePlugins(plugins, savedPlugins) ? 0 : 1;
  const save = async () => {
    if (await form.save()) setSavedPlugins(pluginsRef.current);
  };
  const addPath = async (path: string) => {
    setFolderBusy(true);
    try {
      await librariesApi.addPath(jellyfin, library.Name, path);
      setPaths((list) => [...list, path]);
      setNote({ text: t('server.libraries.folderAdded', { path }), error: false });
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    } finally {
      setFolderBusy(false);
    }
  };
  const removePath = async (path: string) => {
    if (!(await ask({ title: t('server.libraries.removeFolder'), message: t('server.libraries.removeFolderConfirm', { path }), confirmLabel: t('server.libraries.removeFolder'), danger: true }))) return;
    setFolderBusy(true);
    try {
      await librariesApi.removePath(jellyfin, library.Name, path);
      setPaths((list) => list.filter((p) => p !== path));
      setNote({ text: t('server.libraries.folderRemoved', { path }), error: false });
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    } finally {
      setFolderBusy(false);
    }
  };
  const invalid = Object.keys(form.plan.errors).length > 0;
  return (
    <AdminPage title={library.Name} subtitle={t('server.libraries.manageSubtitle', { kind: typeLabel(library.CollectionType) })}
      footer={<SaveBar changes={form.plan.count + pluginChanges} invalid={invalid} busy={form.busy} message={form.message} onSave={() => void save()}
        onDiscard={() => { form.discard(); setPlugins(savedPlugins); }} />}>
      <LinkBox href={'/admin/libraries' as Href} dismissTo label={t('admin.sections.libraries')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
        <Ionicons name="chevron-back" size={14} color={colors.accent} />
        <Text style={{ color: colors.accent, fontSize: font.small + 1, fontWeight: '600' }}>{t('admin.sections.libraries')}</Text>
      </LinkBox>
      {note ? <Note text={note.text} error={note.error} /> : null}
      <View role="group" aria-label={t('server.libraries.folders')}
        style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '700' }}>{t('server.libraries.folders')}</Text>
        <Text style={{ color: colors.textDim, fontSize: font.small + 1 }}>{t('server.libraries.foldersHint')}</Text>
        <Folders paths={paths} busy={folderBusy} onAdd={(p) => void addPath(p)} onRemove={(p) => void removePath(p)} />
      </View>
      <LibraryOptionsEditor groups={groups} form={form} options={choices} plugins={plugins} onPlugins={setPlugins} available={available} />
      {element}
    </AdminPage>
  );
}
