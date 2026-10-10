// "Modifier les sous-titres", as jellyfin-web 12.1's editor (src/components/subtitleeditor/, subtitleuploader/):
// "Mes sous-titres" - every subtitle track, a file beside the video deleted after a confirmation -, "Téléverser des
// sous-titres" (a file, its language, forced, for the deaf), and "Rechercher des sous-titres" (ViewLok's search,
// the one every member has: ui/item/SubtitleSearch.tsx).

import { createElement, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { currentLang, t } from '@/i18n';
import { api, jellyfin } from '@/lib/jellyfin';
import { itemAdminApi, subtitleFormat, subtitleTracks, SUBTITLE_EXTENSIONS } from '@/lib/jellyfin/itemAdmin';
import { languageName } from '@/lib/playback/tracks';
import { useAsync } from '@/lib/useAsync';
import { useConfirm } from '../../admin/ConfirmDialog';
import { Message, SelectField, Toggle } from '../../jellycrowd/member/Fields';
import { Modal } from '../../jellycrowd/member/Modal';
import { Button, IconButton } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { SubtitleSearch } from '../SubtitleSearch';

/** A file's content as base64, without the data: prefix (jellyfin-web's readFileAsBase64). */
const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result ?? '').split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

export function SubtitleEditor({ itemId, title, onClose }: { itemId: string; title: string; onClose(): void }) {
  const item = useAsync((signal) => api.item(jellyfin, itemId, signal), [itemId]);
  const cultures = useAsync((signal) => itemAdminApi.cultures(jellyfin, signal), []);
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement | null>(null);
  // Jellyfin's three letters ("fra"), the app's language until one is chosen.
  const [chosenLanguage, setLanguage] = useState('');
  const [forced, setForced] = useState(false);
  const [deaf, setDeaf] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [searching, setSearching] = useState(false);
  const tracks = subtitleTracks(item.data?.MediaSources?.[0]?.MediaStreams ?? []);
  const seen = new Set<string>();
  const languages = (cultures.data ?? [])
    .filter((c) => c.ThreeLetterISOLanguageName && !seen.has(c.ThreeLetterISOLanguageName) && seen.add(c.ThreeLetterISOLanguageName))
    .map((c) => ({ value: c.ThreeLetterISOLanguageName, label: languageName(c.ThreeLetterISOLanguageName) ?? c.DisplayName }))
    .sort((a, b) => a.label.localeCompare(b.label, currentLang()));
  const language = chosenLanguage
    || (cultures.data ?? []).find((c) => c.TwoLetterISOLanguageName === currentLang())?.ThreeLetterISOLanguageName
    || (currentLang() === 'fr' ? 'fra' : 'eng');

  const remove = async (index: number, name: string) => {
    const ok = await confirm.ask({ title: t('media.subtitles.confirmTitle'), message: t('media.subtitles.confirmText'), details: [name], confirmLabel: t('media.subtitles.confirm'), danger: true });
    if (!ok) return;
    setBusy(`delete${index}`);
    try {
      await itemAdminApi.deleteSubtitle(jellyfin, itemId, index);
      setMessage({ text: t('media.subtitles.deleted'), tone: 'ok' });
      item.reload();
    } catch {
      setMessage({ text: t('media.subtitles.deleteFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const upload = async () => {
    const format = file ? subtitleFormat(file.name) : null;
    if (!file || !format) {
      setMessage({ text: t('media.subtitles.fileWrong'), tone: 'error' });
      return;
    }
    setBusy('upload');
    try {
      await itemAdminApi.uploadSubtitle(jellyfin, itemId, { Data: await readBase64(file), Language: language, Format: format, IsForced: forced, IsHearingImpaired: deaf });
      setMessage({ text: t('media.subtitles.uploaded'), tone: 'ok' });
      setFile(null);
      if (input.current) input.current.value = '';
      item.reload();
    } catch {
      setMessage({ text: t('media.subtitles.uploadFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const picker = Platform.OS !== 'web' ? null : createElement('input', {
    ref: input, type: 'file', accept: SUBTITLE_EXTENSIONS.join(','), style: { display: 'none' }, 'aria-hidden': true, tabIndex: -1,
    onChange: (e: { target: HTMLInputElement }) => {
      const chosen = e.target.files?.[0] ?? null;
      setFile(chosen);
      setMessage(chosen && !subtitleFormat(chosen.name) ? { text: t('media.subtitles.fileWrong'), tone: 'error' } : null);
    },
  });

  return (
    <>
      <Modal title={t('media.subtitles.title', { title })} onClose={onClose} closeLabel={t('media.subtitles.close')} width={640}>
        {!item.data && !item.error ? <ActivityIndicator color={colors.accent} /> : null}
        <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{t('media.subtitles.mine')}</Text>
        {item.data && !tracks.length ? <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('media.subtitles.none')}</Text> : null}
        <View role="list" style={{ gap: space.xs }}>
          {tracks.map((s) => (
            <View key={s.index} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ color: colors.text, fontSize: font.body }}>{s.title}</Text>
                {s.path ? <Text selectable numberOfLines={2} style={{ color: colors.textDim, fontSize: 12 }}>{s.path}</Text> : null}
              </View>
              {s.deletable ? (
                busy === `delete${s.index}` ? <ActivityIndicator color={colors.textDim} />
                  : <IconButton icon="trash-outline" label={t('media.subtitles.delete', { name: s.title })} onPress={() => void remove(s.index, s.title)} />
              ) : null}
            </View>
          ))}
        </View>
        <Button title={t('media.subtitles.search')} kind="secondary" icon="search" onPress={() => setSearching(true)} />

        <View style={{ gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}>
          <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{t('media.subtitles.upload')}</Text>
          {/* Sending a file takes the browser's file chooser: from the website only. */}
          {Platform.OS !== 'web' ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('common.uploadOnWeb')}</Text> : null}
          {Platform.OS === 'web' ? (
            <>
              {languages.length ? <SelectField label={t('media.subtitles.language')} value={language} onChange={setLanguage} options={languages} /> : null}
              <Toggle label={t('media.subtitles.forced')} value={forced} onChange={setForced} />
              <Toggle label={t('media.subtitles.hearingImpaired')} value={deaf} onChange={setDeaf} />
              {picker}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
                <Button title={t('media.subtitles.choose')} kind="secondary" icon="document-outline" onPress={() => input.current?.click()} />
                <Text style={{ color: file ? colors.text : colors.textDim, fontSize: font.small, flexShrink: 1 }}>
                  {file ? t('media.subtitles.chosen', { name: file.name }) : t('media.subtitles.fileHint')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <Button title={t('media.subtitles.send')} icon="cloud-upload-outline" busy={busy === 'upload'} disabled={!file} onPress={() => void upload()} />
              </View>
            </>
          ) : null}
        </View>
        <Message text={message?.text ?? null} tone={message?.tone} />
        {confirm.element}
      </Modal>
      {searching ? <SubtitleSearch itemId={itemId} title={title} onClose={() => setSearching(false)} onAdded={() => item.reload()} /> : null}
    </>
  );
}
