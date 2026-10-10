// "Informations du média", as jellyfin-web 12.1 shows it (src/components/itemMediaInfo/itemMediaInfo.js): each
// version of the file (container, format, size; its path for an administrator only), then each stream but data
// ones, video first, with the same facts and labels. GET /Items/{id} gives them all. A "Copier" button copies the
// whole text, as jellyfin-web's copy buttons do per block.

import { ActivityIndicator, Text, View } from 'react-native';
import { t } from '@/i18n';
import { jellyfin, api } from '@/lib/jellyfin';
import { shownStreams, sourceFacts, streamFacts, type Fact, type FullSource, type FullStream } from '@/lib/mediaInfo';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { Message } from '../jellycrowd/member/Fields';
import { Modal } from '../jellycrowd/member/Modal';
import { Button } from '../kit';
import { colors, font, space } from '../theme';
import { useState } from 'react';
import * as Clipboard from 'expo-clipboard';

const STREAM_KINDS = ['Video', 'Audio', 'Subtitle', 'Lyric'];

const kindLabel = (type: string) => t(`media.info.kinds.${STREAM_KINDS.includes(type) ? type : 'EmbeddedImage'}` as 'media.info.kinds.Video');

function Facts({ facts }: { facts: Fact[] }) {
  return (
    <View style={{ gap: 2 }}>
      {facts.map(([label, value], i) => (
        <Text key={`${label}${i}`} selectable style={{ color: colors.text, fontSize: font.small, lineHeight: 20 }}>
          <Text style={{ color: colors.textDim, fontWeight: '600' }}>{label} : </Text>{value}
        </Text>
      ))}
    </View>
  );
}

export function MediaInfoDialog({ itemId, title, onClose }: { itemId: string; title: string; onClose(): void }) {
  const { session } = useSession();
  const admin = session?.user.isAdmin === true;
  const item = useAsync((signal) => api.item(jellyfin, itemId, signal), [itemId]);
  const [copied, setCopied] = useState<'ok' | 'error' | null>(null);
  const sources = (item.data?.MediaSources ?? []) as FullSource[];
  const text = () => sources.map((source) => [
    ...(source.Name ? [source.Name] : []),
    ...sourceFacts(source, admin).map(([l, v]) => `${l} : ${v}`),
    ...shownStreams(source.MediaStreams ?? []).flatMap((s) => ['', kindLabel(String(s.Type)), ...streamFacts(s as FullStream, source).map(([l, v]) => `${l} : ${v}`)]),
  ].join('\n')).join('\n\n');
  // expo-clipboard: the browser's clipboard on the web, Android's in the app (which has no navigator.clipboard:
  // the button did nothing there).
  const copy = () => {
    Clipboard.setStringAsync(text()).then((done) => setCopied(done ? 'ok' : 'error'), () => setCopied('error'));
  };
  return (
    <Modal title={t('media.info.dialogTitle', { title })} onClose={onClose} closeLabel={t('media.info.close')} width={640}>
      {item.loading && !item.data ? <ActivityIndicator color={colors.accent} /> : null}
      {item.error ? <Message text={t('media.info.failed')} tone="error" /> : null}
      {item.data && !sources.length ? <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('media.info.none')}</Text> : null}
      {sources.map((source) => (
        <View key={source.Id} style={{ gap: space.md, paddingBottom: space.md, borderBottomWidth: sources.length > 1 ? 1 : 0, borderBottomColor: colors.border }}>
          {source.Name && sources.length > 1 ? <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{source.Name}</Text> : null}
          <Facts facts={sourceFacts(source, admin)} />
          {shownStreams(source.MediaStreams ?? []).map((s) => (
            <View key={s.Index} style={{ gap: 4 }}>
              <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{kindLabel(String(s.Type))}</Text>
              <Facts facts={streamFacts(s as FullStream, source)} />
            </View>
          ))}
        </View>
      ))}
      {sources.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Button title={t('media.info.copy')} kind="secondary" icon="copy-outline" onPress={copy} />
          {copied ? <Text role="status" style={{ color: copied === 'ok' ? colors.accent : colors.danger, fontSize: font.small }}>{t(copied === 'ok' ? 'media.info.copied' : 'media.info.copyFailed')}</Text> : null}
        </View>
      ) : null}
    </Modal>
  );
}
