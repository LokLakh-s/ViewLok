// A path field's browser, as jellyfin-web's (components/directorybrowser): the server's folders from its default
// one (or the field's value), up to the parent, down into a folder; the path can also be typed. "Choisir" gives the
// folder shown, or the file picked when files may be chosen.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { jellyfin } from '@/lib/jellyfin';
import { serverApi } from '@/lib/jellyfin/server/api';
import type { FileSystemEntry } from '@/lib/jellyfin/server/types';
import { useAsync } from '@/lib/useAsync';
import { Modal } from '../../jellycrowd/member/Modal';
import type { PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { SmallButton } from '../controls';
import { Input } from '../settings/inputs';

const ICON: Record<FileSystemEntry['Type'], 'folder-outline' | 'document-outline' | 'desktop-outline' | 'server-outline'> = {
  Directory: 'folder-outline', File: 'document-outline', NetworkComputer: 'desktop-outline', NetworkShare: 'server-outline',
};

export function DirectoryBrowser({ title, initial, files = false, onPick, onClose }: {
  title: string;
  initial: string;
  files?: boolean;
  onPick(path: string): void;
  onClose(): void;
}) {
  // '' is the top: the drives (on Linux, "/" alone).
  const start = useAsync(async (signal) => initial.trim() || (await serverApi.defaultDirectory(jellyfin, signal)) || '', []);
  const [path, setPath] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const shown = path ?? start.data ?? null;
  const listing = useAsync(async (signal) => {
    if (shown === null) return null;
    return shown ? serverApi.directory(jellyfin, shown, files, signal) : serverApi.drives(jellyfin, signal);
  }, [shown, files]);
  const go = (p: string) => { setPath(p); setTyped(null); setFile(null); };
  const up = async () => {
    if (!shown) return;
    try {
      go((await serverApi.parent(jellyfin, shown)) ?? '');
    } catch {
      go('');
    }
  };
  const entries = listing.data ?? [];
  return (
    <Modal title={title} onClose={onClose} closeLabel={t('admin.common.close')} width={640}>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Input label={t('server.browser.path')} value={typed ?? file ?? shown ?? ''} onChangeText={setTyped} placeholder="/" />
        </View>
        <SmallButton title={t('server.browser.open')} icon="arrow-forward" label={t('server.browser.open')}
          disabled={typed === null} onPress={() => typed !== null && go(typed.trim())} />
      </View>
      <View role="list" aria-label={t('server.browser.listLabel')}
        style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden', minHeight: 200 }}>
        {shown ? (
          <Row icon="arrow-up" name={t('server.browser.parent')} onPress={() => void up()} />
        ) : null}
        {listing.error ? (
          <Text role="alert" style={{ color: colors.danger, padding: space.md, fontSize: font.small + 1 }}>{adminErrorMessage(listing.error)}</Text>
        ) : listing.loading && !listing.data ? (
          <Text style={{ color: colors.textDim, padding: space.md }}>{t('common.loading')}</Text>
        ) : entries.length === 0 ? (
          <Text style={{ color: colors.textDim, padding: space.md }}>{t('server.browser.empty')}</Text>
        ) : entries.map((e) => (
          <Row key={e.Path} icon={ICON[e.Type] ?? 'folder-outline'} name={e.Name} selected={file === e.Path}
            onPress={() => (e.Type === 'File' ? setFile(e.Path) : go(e.Path))} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.browser.choose')} kind="primary" icon="checkmark" disabled={!(file ?? shown)}
          onPress={() => { onPick((typed?.trim() || file || shown) ?? ''); onClose(); }} />
      </View>
    </Modal>
  );
}

function Row({ icon, name, onPress, selected = false }: { icon: 'arrow-up' | (typeof ICON)[keyof typeof ICON]; name: string; onPress(): void; selected?: boolean }) {
  return (
    <View role="listitem">
      <Pressable accessibilityRole="button" accessibilityLabel={name} aria-pressed={selected || undefined} onPress={onPress}
        style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md,
          borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: selected ? colors.surfaceHigh : hovered ? colors.surfaceHigh : 'transparent' })}>
        <Ionicons name={icon} size={18} color={colors.textDim} />
        <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body }}>{name}</Text>
      </Pressable>
    </View>
  );
}
