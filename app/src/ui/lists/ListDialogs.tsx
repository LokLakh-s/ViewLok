// « Ajouter à une liste » and « Ajouter à une collection » (asked 20/10/2026, jellyfin-web's): the member's playlists
// (or the collections, for an administrator) to add the titles to, one press each, or a new one named here, made with
// them. From a title's "…", a card's, or a selection's bar. The screen that opened it tells the member what happened
// (`onDone`).

import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { collectionsApi } from '@/lib/collections';
import { jellyfin } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { playlistsApi, readPlaylistName } from '@/lib/playlists';
import { useAsync } from '@/lib/useAsync';
import { playlistsChanged, usePlaylistShelf } from '@/lib/usePlaylists';
import { TextField } from '../jellycrowd/member/Fields';
import { Modal } from '../jellycrowd/member/Modal';
import { Button, ErrorText, type PressState } from '../kit';
import { colors, font, radius, space } from '../theme';

interface Target {
  Id: string;
  Name?: string;
  ChildCount?: number | null;
}

/** One playlist or collection to add to: its name, how many titles, a press. */
function TargetRow({ target, count, busy, disabled, onPress }: {
  target: Target; count: string | null; busy: boolean; disabled: boolean; onPress(): void;
}) {
  const name = target.Name ?? '';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('lists.add.addTo', { name })} disabled={disabled} onPress={onPress}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: radius.md,
        backgroundColor: hovered ? colors.surfaceHigh : 'transparent', opacity: pressed ? 0.8 : disabled && !busy ? 0.5 : 1,
      })}>
      <Ionicons name="add-circle-outline" size={22} color={colors.accent} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{name}</Text>
        {count ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{count}</Text> : null}
      </View>
      {busy ? <ActivityIndicator color={colors.accent} /> : null}
    </Pressable>
  );
}

/** The list to pick from, then a new one by name: the same for playlists and collections. */
function PickOrCreate({ title, onClose, existingTitle, targets, loadError, noneText, countOf, newTitle, nameLabel, namePlaceholder, createLabel, note,
  add, create }: {
  title: string;
  onClose(): void;
  existingTitle: string;
  targets: Target[] | undefined;
  loadError: string | null;
  noneText: string;
  countOf(target: Target): string | null;
  newTitle: string;
  nameLabel: string;
  namePlaceholder: string;
  createLabel: string;
  note?: string | null;
  add(target: Target): Promise<void>;
  create(name: string): Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState('');
  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setFailed(false);
    try {
      await action();
      onClose();
    } catch {
      setFailed(true);
      setBusy(null);
    }
  };
  const typed = readPlaylistName(name);
  return (
    <Modal title={title} onClose={onClose} closeLabel={t('lists.share.close')} width={480}>
      <View style={{ gap: space.xs }}>
        <Text accessibilityRole="header" style={{ color: colors.textDim, fontSize: font.small, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' }}>{existingTitle}</Text>
        {loadError ? <ErrorText>{loadError}</ErrorText> : null}
        {!targets && !loadError ? <ActivityIndicator color={colors.accent} style={{ alignSelf: 'flex-start', margin: space.md }} /> : null}
        {targets && !targets.length ? <Text style={{ color: colors.textDim, fontSize: font.body, paddingVertical: space.sm }}>{noneText}</Text> : null}
        {targets?.map((target) => (
          <TargetRow key={target.Id} target={target} count={countOf(target)} busy={busy === target.Id} disabled={busy !== null}
            onPress={() => void run(target.Id, () => add(target))} />
        ))}
      </View>
      <View style={{ gap: space.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.lg }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{newTitle}</Text>
        <TextField label={nameLabel} value={name} onChange={setName} placeholder={namePlaceholder} maxLength={100} />
        {note ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{note}</Text> : null}
        <View style={{ alignSelf: 'flex-start' }}>
          <Button icon="add" title={createLabel} busy={busy === 'new'} disabled={!typed || busy !== null} onPress={() => { if (typed) void run('new', () => create(typed)); }} />
        </View>
      </View>
      {failed ? <ErrorText>{t('lists.add.failed')}</ErrorText> : null}
    </Modal>
  );
}

const containsFolders = (items: readonly BaseItem[]) => items.some((i) => i.IsFolder);

/** « Ajouter à une liste »: the member's own playlists, or a new one. */
export function AddToPlaylistDialog({ items, onClose, onDone }: { items: readonly BaseItem[]; onClose(): void; onDone(text: string): void }) {
  const shelf = usePlaylistShelf();
  const ids = items.map((i) => i.Id);
  const one = items.length === 1 ? items[0]!.Name ?? '' : null;
  return (
    <PickOrCreate
      title={one !== null ? t('lists.add.titleOf', { title: one }) : t('lists.add.titleMany', { count: items.length })}
      onClose={onClose}
      existingTitle={t('lists.add.yours')}
      targets={shelf.data?.mine}
      loadError={shelf.error ? t('lists.playlists.failed') : null}
      noneText={t('lists.add.none')}
      countOf={(p) => (p.ChildCount != null ? t('lists.videos', { count: p.ChildCount }) : null)}
      newTitle={t('lists.add.new')}
      nameLabel={t('lists.add.name')}
      namePlaceholder={t('lists.add.namePlaceholder')}
      createLabel={t('lists.add.create')}
      note={containsFolders(items) ? t('lists.add.seriesNote') : null}
      add={async (p) => {
        await playlistsApi.add(jellyfin, p.Id, ids);
        playlistsChanged();
        onDone(t('lists.add.added', { name: p.Name ?? '' }));
      }}
      create={async (name) => {
        await playlistsApi.create(jellyfin, name, ids);
        playlistsChanged();
        onDone(t('lists.add.added', { name }));
      }}
    />
  );
}

/** « Ajouter à une collection » (an administrator): the collections, or a new one. */
export function AddToCollectionDialog({ items, onClose, onDone }: { items: readonly BaseItem[]; onClose(): void; onDone(text: string): void }) {
  const all = useAsync((signal) => collectionsApi.all(jellyfin, signal).then((r) => r.Items), []);
  const ids = items.map((i) => i.Id);
  const one = items.length === 1 ? items[0]!.Name ?? '' : null;
  return (
    <PickOrCreate
      title={one !== null ? t('lists.collections.addTitleOf', { title: one }) : t('lists.collections.addTitleMany', { count: items.length })}
      onClose={onClose}
      existingTitle={t('lists.collections.existing')}
      targets={all.data}
      loadError={all.error ? t('lists.collections.loadFailed') : null}
      noneText={t('lists.collections.none')}
      countOf={(c) => (c.ChildCount != null ? t('lists.titles', { count: c.ChildCount }) : null)}
      newTitle={t('lists.collections.new')}
      nameLabel={t('lists.collections.name')}
      namePlaceholder={t('lists.collections.namePlaceholder')}
      createLabel={t('lists.collections.create')}
      add={async (c) => {
        await collectionsApi.add(jellyfin, c.Id, ids);
        onDone(t('lists.collections.added', { name: c.Name ?? '' }));
      }}
      create={async (name) => {
        await collectionsApi.create(jellyfin, name, ids);
        onDone(t('lists.collections.added', { name }));
      }}
    />
  );
}

/** A name to type, and its button: a new playlist (empty), or a playlist renamed. */
export function NameDialog({ title, label, placeholder, initial = '', submitLabel, onSubmit, onClose }: {
  title: string; label: string; placeholder?: string; initial?: string; submitLabel: string;
  /** Rejects when it did not work: the dialog says so and stays. */
  onSubmit(name: string): Promise<void>;
  onClose(): void;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const typed = readPlaylistName(name);
  const submit = async () => {
    if (!typed) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSubmit(typed);
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose} closeLabel={t('lists.share.close')} width={440}>
      <TextField label={label} value={name} onChange={setName} placeholder={placeholder} maxLength={100} />
      {failed ? <ErrorText>{t('lists.playlist.failed')}</ErrorText> : null}
      <View style={{ alignSelf: 'flex-start' }}>
        <Button title={submitLabel} busy={busy} disabled={!typed || typed === initial.trim()} onPress={() => void submit()} />
      </View>
    </Modal>
  );
}
