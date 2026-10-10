// "Rechercher des sous-titres" (asked 02/10/2026), from a film's or an episode's "…": what the subtitle providers
// (Open Subtitles) offer in a language, best first as they rank them, each with what it is (for the deaf, forced,
// machine-translated, made for this very file), and "Ajouter" - any member may (decided 02/10), ten a day; ViewLok's
// server adds it next to the video (lib/subtitles.ts). It then shows in the player's subtitles.

import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { num, t } from '@/i18n';
import { languageName } from '@/lib/playback/tracks';
import { defaultSearchLanguage, SEARCH_LANGUAGES, subtitleErrorText as failure, subtitles, type RemoteSubtitle } from '@/lib/subtitles';
import { useAsync } from '@/lib/useAsync';
import { Message, SelectField } from '../jellycrowd/member/Fields';
import { Modal } from '../jellycrowd/member/Modal';
import { Button } from '../kit';
import { colors, font, radius, space } from '../theme';

function Badge({ text }: { text: string }) {
  return <Text style={{ color: colors.gold, borderWidth: 1, borderColor: `${colors.gold}66`, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1, fontSize: 12, fontWeight: '600' }}>{text}</Text>;
}

function Result({ sub, onAdd, busy, added }: { sub: RemoteSubtitle; onAdd(): void; busy: boolean; added: boolean }) {
  const facts = [sub.Provider, sub.Format?.toUpperCase(), sub.Downloads ? t('title.subtitles.downloads', { count: sub.Downloads, n: num(sub.Downloads) }) : null]
    .filter((x): x is string => !!x);
  const badges = [
    sub.HashMatch ? t('title.subtitles.exact') : null,
    sub.HearingImpaired ? t('player.tracks.hearingImpaired') : null,
    sub.Forced ? t('player.tracks.forced') : null,
    sub.MachineTranslated ? t('title.subtitles.machine') : null,
  ].filter((x): x is string => !!x);
  return (
    <View role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={2} style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{sub.Name ?? sub.Id}</Text>
        {facts.length ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{facts.join(' · ')}</Text> : null}
        {badges.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{badges.map((b) => <Badge key={b} text={b} />)}</View> : null}
      </View>
      <Button kind={added ? 'secondary' : 'primary'} icon={added ? 'checkmark' : 'add'} title={added ? t('title.subtitles.added') : t('title.subtitles.add')}
        label={t('title.subtitles.addLabel', { name: sub.Name ?? sub.Id })} busy={busy} disabled={added} onPress={onAdd} />
    </View>
  );
}

export function SubtitleSearch({ itemId, title, onClose, onAdded }: { itemId: string; title: string; onClose(): void; onAdded(): void }) {
  const [language, setLanguage] = useState(defaultSearchLanguage);
  const found = useAsync((signal) => subtitles.search(itemId, language, signal), [itemId, language]);
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  useEffect(() => setMessage(null), [language]);

  const add = async (sub: RemoteSubtitle) => {
    setBusy(sub.Id);
    setMessage(null);
    try {
      await subtitles.download(itemId, sub.Id);
      setAdded((a) => [...a, sub.Id]);
      setMessage({ text: t('title.subtitles.addedText'), tone: 'ok' });
      onAdded();
    } catch (e) {
      setMessage({ text: failure(e), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const options = SEARCH_LANGUAGES.map((code) => ({ value: code, label: languageName(code) ?? code })).sort((a, b) => a.label.localeCompare(b.label));
  return (
    <Modal title={t('title.subtitles.title', { title })} onClose={onClose} closeLabel={t('title.subtitles.close')} width={640}>
      <SelectField label={t('title.subtitles.language')} value={language} onChange={setLanguage} options={options} />
      <Message text={message?.text ?? null} tone={message?.tone} />
      {found.data ? (
        found.data.length ? (
          <ScrollView role="list" aria-label={t('title.subtitles.results')} style={{ maxHeight: 420 }} nestedScrollEnabled>
            {found.data.map((s) => <Result key={s.Id} sub={s} busy={busy === s.Id} added={added.includes(s.Id)} onAdd={() => void add(s)} />)}
          </ScrollView>
        ) : <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('title.subtitles.none')}</Text>
      ) : found.error ? (
        <Message text={failure(found.error)} tone="error" />
      ) : (
        <View style={{ padding: space.lg, alignItems: 'center', borderRadius: radius.md }}>
          <ActivityIndicator color={colors.accent} accessibilityLabel={t('title.subtitles.searching')} />
        </View>
      )}
    </Modal>
  );
}
