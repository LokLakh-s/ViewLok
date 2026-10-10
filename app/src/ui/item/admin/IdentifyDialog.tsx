// "Identifier", as jellyfin-web 12.1's dialog (src/components/itemidentifier/itemidentifier.js): the item's path, a
// name, a year and each external id Jellyfin knows for its kind (all empty at first, as there); "Rechercher" lists
// what the metadata providers answer; one chosen, "Remplacer les images existantes" (on by default) and "OK" apply
// it. Pictures of the results come from TMDB (the site's policy lets no other host in): the name stands in otherwise.

import { useState } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { t } from '@/i18n';
import { api, jellyfin } from '@/lib/jellyfin';
import { identifyLookup, itemAdminApi, type RemoteSearchResult } from '@/lib/jellyfin/itemAdmin';
import { useAsync } from '@/lib/useAsync';
import { Message, TextField, Toggle } from '../../jellycrowd/member/Fields';
import { Modal } from '../../jellycrowd/member/Modal';
import { Button } from '../../kit';
import type { PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';

function ResultPicture({ result }: { result: RemoteSearchResult }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ width: 80, height: 120, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
      {result.ImageUrl && !failed
        ? <Image source={{ uri: result.ImageUrl }} accessibilityIgnoresInvertColors resizeMode="cover" onError={() => setFailed(true)} style={{ width: 80, height: 120 }} />
        : <Text numberOfLines={4} style={{ color: colors.textDim, fontSize: 11, textAlign: 'center', padding: 4 }}>{result.Name}</Text>}
    </View>
  );
}

function resultLines(r: RemoteSearchResult): string[] {
  return [r.ProductionYear ? String(r.ProductionYear) : null, r.SearchProviderName ?? null].filter((x): x is string => !!x);
}

export function IdentifyDialog({ itemId, title, onClose, onDone }: { itemId: string; title: string; onClose(): void; onDone(text: string): void }) {
  const item = useAsync((signal) => api.item(jellyfin, itemId, signal), [itemId]);
  const known = useAsync((signal) => itemAdminApi.externalIds(jellyfin, itemId, signal), [itemId]);
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [ids, setIds] = useState<Record<string, string>>({});
  const [results, setResults] = useState<RemoteSearchResult[] | null>(null);
  const [chosen, setChosen] = useState<RemoteSearchResult | null>(null);
  const [replaceImages, setReplaceImages] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const type = String(item.data?.Type ?? '');
  const withYear = type !== 'BoxSet' && type !== 'Person';
  const path = (item.data as { Path?: string } | undefined)?.Path;

  const search = async () => {
    // Every id Jellyfin offers, empty ones included (as jellyfin-web's form sends them).
    const all = Object.fromEntries((known.data ?? []).map((k) => [k.Key, ids[k.Key] ?? '']));
    const body = identifyLookup({ itemId, name, year: withYear ? year : '', ids: all });
    if (!body) {
      setMessage(t('media.identify.needNameOrId'));
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      setResults(await itemAdminApi.remoteSearch(jellyfin, type, body));
    } catch {
      setMessage(t('media.identify.failed'));
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!chosen) return;
    setBusy(true);
    setMessage(null);
    try {
      await itemAdminApi.applySearch(jellyfin, itemId, chosen, replaceImages);
      onDone(t('media.identify.applied', { title }));
    } catch {
      setMessage(t('media.identify.applyFailed'));
      setBusy(false);
    }
  };

  return (
    <Modal title={t('media.identify.title', { title })} onClose={onClose} closeLabel={t('media.identify.close')} width={640}>
      {!item.data && !item.error ? <ActivityIndicator color={colors.accent} /> : null}
      {chosen ? (
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
            <ResultPicture result={chosen} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{chosen.Name}</Text>
              <Text style={{ color: colors.textDim, fontSize: font.small }}>{resultLines(chosen).join(' · ')}</Text>
              {chosen.Overview ? <Text numberOfLines={5} style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{chosen.Overview}</Text> : null}
            </View>
          </View>
          <Toggle label={t('media.identify.replaceImages')} value={replaceImages} onChange={setReplaceImages} />
          <Message text={message} tone="error" />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
            <Button title={t('media.identify.back')} kind="secondary" onPress={() => setChosen(null)} />
            <Button title={t('media.identify.apply')} icon="checkmark" busy={busy} onPress={() => void apply()} />
          </View>
        </View>
      ) : item.data ? (
        <>
          {path ? (
            <Text selectable style={{ color: colors.textDim, fontSize: font.small }}>
              <Text style={{ fontWeight: '600' }}>{t('media.identify.path')} : </Text>{path}
            </Text>
          ) : null}
          <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{t('media.identify.help')}</Text>
          <TextField label={t('media.identify.name')} value={name} onChange={setName} />
          {withYear ? <TextField label={t('media.identify.year')} value={year} onChange={(v) => setYear(v.replace(/[^\d]/g, '').slice(0, 4))} /> : null}
          {(known.data ?? []).map((k) => {
            const label = t('media.identify.externalId', { name: k.Type ? `${k.Name} ${k.Type}` : k.Name });
            return <TextField key={`${k.Key}${k.Type ?? ''}`} label={label} value={ids[k.Key] ?? ''} onChange={(v) => setIds((all) => ({ ...all, [k.Key]: v }))} />;
          })}
          <Message text={message} tone="error" />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Button title={t('media.identify.search')} icon="search" busy={busy} onPress={() => void search()} />
          </View>
          {results ? (
            <View style={{ gap: space.sm }}>
              <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{t('media.identify.results')}</Text>
              {results.length === 0 ? <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('media.identify.none')}</Text> : null}
              <View role="list" style={{ gap: space.sm }}>
                {results.map((r, i) => (
                  <View key={`${r.SearchProviderName ?? ''}${i}`} role="listitem">
                    <Pressable accessibilityRole="button"
                      accessibilityLabel={t('media.identify.choose', { name: [r.Name, ...resultLines(r)].filter(Boolean).join(', ') })}
                      onPress={() => setChosen(r)}
                      style={({ hovered, pressed }: PressState) => ({ flexDirection: 'row', gap: space.md, padding: space.sm, borderRadius: radius.md,
                        backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent', borderWidth: 1, borderColor: colors.border })}>
                      <ResultPicture result={r} />
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{r.Name}</Text>
                        <Text style={{ color: colors.textDim, fontSize: font.small }}>{resultLines(r).join(' · ')}</Text>
                      </View>
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </>
      ) : null}
    </Modal>
  );
}
