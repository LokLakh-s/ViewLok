// "Modifier les images", as jellyfin-web 12.1's editor (src/components/imageeditor/, imageDownloader/,
// imageUploader/): the item's images, then its backdrops in their order (moved left or right), each searched online
// for its kind or deleted after a confirmation; "Rechercher en ligne" lists the providers' images (by kind and
// source, all languages or not, 30 a page) and downloads one; "Téléverser une image" sends a file as a kind.
// Previews come from Jellyfin, or TMDB for the providers' (the site's policy lets no other host in: their name and
// size stand in, and downloading works all the same, the server fetching it).

import { createElement, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { num, t, type Key } from '@/i18n';
import { jellyfinUrl } from '@/lib/config';
import { jellyfin } from '@/lib/jellyfin';
import {
  IMAGE_KINDS, imageContentType, imageGroups, itemAdminApi, REMOTE_PAGE, remoteImagesQuery, type ImageInfo, type RemoteImageInfo,
} from '@/lib/jellyfin/itemAdmin';
import { buildUrl } from '@/lib/jellyfin/urls';
import { useAsync } from '@/lib/useAsync';
import { imagePixelRatio } from '@/lib/uiScale';
import { useConfirm } from '../../admin/ConfirmDialog';
import { base64Of } from '../../admin/settings/inputs';
import { Message, SelectField, Toggle } from '../../jellycrowd/member/Fields';
import { Modal } from '../../jellycrowd/member/Modal';
import { Button, IconButton } from '../../kit';
import type { PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';

type View_ = 'list' | 'remote' | 'upload';

const kindName = (kind: string | null | undefined) => {
  const k = kind ?? '';
  const known = ['Primary', 'Art', 'Backdrop', 'Banner', 'Box', 'BoxRear', 'Disc', 'Logo', 'Menu', 'Thumb', 'Screenshot', 'Chapter', 'Profile'];
  return known.includes(k) ? t(`media.images.kinds.${k}` as 'media.images.kinds.Primary') : k;
};

/** An image of the item, as Jellyfin serves it (its tag keeps the cache right). */
function itemImageUrl(itemId: string, info: ImageInfo, width: number): string {
  return buildUrl(jellyfinUrl(), `/Items/${encodeURIComponent(itemId)}/Images/${info.ImageType}${info.ImageIndex == null ? '' : `/${info.ImageIndex}`}`, {
    tag: info.ImageTag ?? undefined, maxWidth: Math.round(width * imagePixelRatio()), quality: 90,
  });
}

function Preview({ uri, width, height, fallback }: { uri: string | null; width: number; height: number; fallback: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ width, height, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
      {uri && !failed
        ? <Image source={{ uri }} resizeMode="contain" accessibilityIgnoresInvertColors onError={() => setFailed(true)} style={{ width, height }} />
        : <Text style={{ color: colors.textDim, fontSize: 11, textAlign: 'center', padding: 6 }}>{fallback}</Text>}
    </View>
  );
}

/** The best size to send for a kind (29/10/2026, the administrator: "give the optimal resolution"): the usual artwork
 * sizes (fanart.tv's, which Jellyfin's providers serve); none said for the rarer kinds. A poster that is wide or square
 * is shown in its own shape (posterShape). */
const BEST_SIZE: Record<string, Key> = {
  Primary: 'media.images.best.primary', Backdrop: 'media.images.best.backdrop', Thumb: 'media.images.best.thumb',
  Logo: 'media.images.best.logo', Art: 'media.images.best.art', Banner: 'media.images.best.banner', Disc: 'media.images.best.disc',
};

export function ImageEditor({ itemId, title, onClose }: { itemId: string; title: string; onClose(): void }) {
  const infos = useAsync((signal) => itemAdminApi.images(jellyfin, itemId, signal), [itemId]);
  const providers = useAsync((signal) => itemAdminApi.remoteProviders(jellyfin, itemId, signal).catch(() => []), [itemId]);
  const confirm = useConfirm();
  const [view, setView] = useState<View_>('list');
  const [kind, setKind] = useState('');
  const [source, setSource] = useState('');
  const [allLanguages, setAllLanguages] = useState(false);
  const [start, setStart] = useState(0);
  const [uploadKind, setUploadKind] = useState('Primary');
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const remote = useAsync(
    (signal) => (view === 'remote' ? itemAdminApi.remoteImages(jellyfin, itemId, remoteImagesQuery({ type: kind, provider: source, allLanguages, startIndex: start }), signal) : Promise.resolve(null)),
    [view, itemId, kind, source, allLanguages, start],
  );
  const { images, backdrops } = imageGroups(infos.data ?? []);
  const searchable = (providers.data ?? []).length > 0;

  const act = async (key: string, run: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setMessage(null);
    try {
      await run();
      setMessage({ text: ok, tone: 'ok' });
      infos.reload();
    } catch {
      setMessage({ text: t('media.images.failed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const remove = async (info: ImageInfo) => {
    const name = kindName(info.ImageType);
    const ok = await confirm.ask({ title: t('media.images.confirmTitle'), message: t('media.images.confirmText', { kind: name }), confirmLabel: t('media.images.confirm'), danger: true });
    if (ok) await act(`delete${info.ImageType}${info.ImageIndex ?? ''}`, () => itemAdminApi.deleteImage(jellyfin, itemId, info.ImageType, info.ImageIndex), t('media.images.deleted'));
  };
  const searchFor = (k: string) => {
    setKind(k);
    setStart(0);
    setView('remote');
  };

  const card = (info: ImageInfo, backdrop: boolean, position: number) => {
    const name = kindName(info.ImageType);
    const w = backdrop ? 192 : info.ImageType === 'Primary' ? 108 : 160;
    const h = backdrop ? 108 : info.ImageType === 'Primary' ? 160 : 90;
    return (
      <View key={`${info.ImageType}${info.ImageIndex ?? ''}`} role="listitem" style={{ width: Math.max(w, 160), gap: 4 }}>
        <Preview uri={itemImageUrl(itemId, info, w)} width={w} height={h} fallback={name} />
        <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{name}</Text>
        {info.Width && info.Height ? <Text style={{ color: colors.textDim, fontSize: 12 }}>{t('media.images.size', { width: num(info.Width), height: num(info.Height) })}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {backdrop && position > 0 ? <IconButton icon="chevron-back" size={36} label={t('media.images.moveLeft')}
            onPress={() => void act('move', () => itemAdminApi.moveImage(jellyfin, itemId, 'Backdrop', info.ImageIndex ?? position, (info.ImageIndex ?? position) - 1), t('media.images.moved'))} /> : null}
          {backdrop && position < backdrops.length - 1 ? <IconButton icon="chevron-forward" size={36} label={t('media.images.moveRight')}
            onPress={() => void act('move', () => itemAdminApi.moveImage(jellyfin, itemId, 'Backdrop', info.ImageIndex ?? position, (info.ImageIndex ?? position) + 1), t('media.images.moved'))} /> : null}
          {searchable ? <IconButton icon="search" size={36} label={t('media.images.search', { kind: name })} onPress={() => searchFor(info.ImageType)} /> : null}
          {busy === `delete${info.ImageType}${info.ImageIndex ?? ''}` ? <ActivityIndicator color={colors.textDim} />
            : <IconButton icon="trash-outline" size={36} label={t('media.images.delete', { kind: name })} onPress={() => void remove(info)} />}
        </View>
      </View>
    );
  };

  const remoteResult = remote.data;
  const total = remoteResult?.TotalRecordCount ?? 0;
  const remoteCard = (img: RemoteImageInfo, i: number) => {
    const name = kindName(img.Type);
    const size = img.Width && img.Height ? t('media.images.size', { width: num(img.Width), height: num(img.Height) }) : '';
    const sourceName = img.ProviderName ?? '';
    const thumb = img.ThumbnailUrl ?? img.Url ?? null;
    const wide = img.Type === 'Backdrop' || img.Type === 'Thumb' || img.Type === 'Banner' || img.Type === 'Art' || img.Type === 'Logo';
    return (
      <View key={`${img.Url}${i}`} role="listitem" style={{ width: 200 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('media.images.download', { kind: name, size, source: sourceName })} disabled={busy !== null}
          onPress={() => img.Url && void act(`dl${i}`, () => itemAdminApi.downloadRemote(jellyfin, itemId, img.Type ?? 'Primary', img.Url!, img.ProviderName), t('media.images.downloaded'))}
          style={({ hovered, pressed }: PressState) => ({ gap: 4, padding: 6, borderRadius: radius.md, borderWidth: 1, borderColor: hovered || pressed ? colors.accent : colors.border })}>
          <Preview uri={thumb && thumb.startsWith('https://image.tmdb.org/') ? thumb : null} width={186} height={wide ? 105 : 186} fallback={t('media.images.notShown', { source: sourceName })} />
          <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{name}{size ? ` · ${size}` : ''}</Text>
          <Text style={{ color: colors.textDim, fontSize: 12 }}>
            {[sourceName, img.Language ?? null, img.CommunityRating ? t('media.images.rating', { rating: num(img.CommunityRating, { maximumFractionDigits: 1 }), votes: num(img.VoteCount ?? 0) }) : null].filter(Boolean).join(' · ')}
          </Text>
          {busy === `dl${i}` ? <ActivityIndicator color={colors.accent} /> : null}
        </Pressable>
      </View>
    );
  };

  const picker = Platform.OS !== 'web' ? null : createElement('input', {
    ref: input, type: 'file', accept: 'image/*', style: { display: 'none' }, 'aria-hidden': true, tabIndex: -1,
    onChange: (e: { target: HTMLInputElement }) => {
      const chosen = e.target.files?.[0] ?? null;
      setFile(chosen);
      setMessage(chosen && !chosen.type.startsWith('image/') ? { text: t('media.images.notImage'), tone: 'error' } : null);
    },
  });
  const upload = async () => {
    if (!file || !file.type.startsWith('image/')) {
      setMessage({ text: t('media.images.notImage'), tone: 'error' });
      return;
    }
    setBusy('upload');
    setMessage(null);
    try {
      await itemAdminApi.uploadImage(jellyfin, itemId, uploadKind, await base64Of(file), imageContentType(file.name, file.type));
      setMessage({ text: t('media.images.uploaded'), tone: 'ok' });
      setFile(null);
      if (input.current) input.current.value = '';
      infos.reload();
      setView('list');
    } catch {
      setMessage({ text: t('media.images.uploadFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const kindOptions = IMAGE_KINDS.map((k) => ({ value: k, label: kindName(k) }));
  return (
    <Modal title={t('media.images.title', { title })} onClose={onClose} closeLabel={t('media.images.close')} width={900}>
      {view === 'list' ? (
        <>
          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
            {searchable ? <Button title={t('media.images.browse')} kind="secondary" icon="search" onPress={() => searchFor('')} /> : null}
            {/* Sending a file takes the browser's file chooser: from the website only. */}
            {Platform.OS === 'web' ? <Button title={t('media.images.upload')} kind="secondary" icon="cloud-upload-outline" onPress={() => setView('upload')} /> : null}
          </View>
          <Message text={message?.text ?? null} tone={message?.tone} />
          {!infos.data && !infos.error ? <ActivityIndicator color={colors.accent} /> : null}
          <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{t('media.images.images')}</Text>
          {infos.data && !images.length ? <Text style={{ color: colors.textDim }}>{t('media.images.none')}</Text> : null}
          <View role="list" aria-label={t('media.images.images')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{images.map((i, n) => card(i, false, n))}</View>
          <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{t('media.images.backdrops')}</Text>
          {infos.data && !backdrops.length ? <Text style={{ color: colors.textDim }}>{t('media.images.none')}</Text> : null}
          <View role="list" aria-label={t('media.images.backdrops')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{backdrops.map((i, n) => card(i, true, n))}</View>
          {confirm.element}
        </>
      ) : view === 'remote' ? (
        <>
          <Button title={t('media.images.back')} kind="secondary" icon="arrow-back" onPress={() => { setView('list'); setMessage(null); }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, alignItems: 'flex-end' }}>
            <SelectField label={t('media.images.type')} value={kind} onChange={(v) => { setKind(v); setStart(0); }} options={[{ value: '', label: t('media.images.all') }, ...kindOptions]} />
            <SelectField label={t('media.images.source')} value={source} onChange={(v) => { setSource(v); setStart(0); }}
              options={[{ value: '', label: t('media.images.all') }, ...(remoteResult?.Providers ?? []).map((p) => ({ value: p, label: p }))]} />
            <Toggle label={t('media.images.allLanguages')} value={allLanguages} onChange={(v) => { setAllLanguages(v); setStart(0); }} />
          </View>
          <Message text={message?.text ?? null} tone={message?.tone} />
          {remote.loading && !remoteResult ? <ActivityIndicator color={colors.accent} /> : null}
          {remoteResult && !remoteResult.Images.length ? <Text style={{ color: colors.textDim }}>{t('media.images.remoteNone')}</Text> : null}
          {total > REMOTE_PAGE ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <IconButton icon="arrow-back" label={t('media.images.previous')} onPress={() => setStart(Math.max(0, start - REMOTE_PAGE))} />
              <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('media.images.page', { from: num(start + 1), to: num(Math.min(start + REMOTE_PAGE, total)), total: num(total) })}</Text>
              <IconButton icon="arrow-forward" label={t('media.images.next')} onPress={() => start + REMOTE_PAGE < total && setStart(start + REMOTE_PAGE)} />
            </View>
          ) : null}
          <View role="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{(remoteResult?.Images ?? []).map(remoteCard)}</View>
        </>
      ) : (
        <View style={{ gap: space.md }}>
          <Button title={t('media.images.back')} kind="secondary" icon="arrow-back" onPress={() => { setView('list'); setMessage(null); }} />
          <SelectField label={t('media.images.imageType')} value={uploadKind} onChange={setUploadKind} options={kindOptions} />
          {BEST_SIZE[uploadKind] ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t(BEST_SIZE[uploadKind])}</Text> : null}
          {picker}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
            <Button title={t('media.images.choose')} kind="secondary" icon="image-outline" onPress={() => input.current?.click()} />
            <Text style={{ color: file ? colors.text : colors.textDim, fontSize: font.small, flexShrink: 1 }}>{file ? t('media.images.chosen', { name: file.name }) : t('media.images.fileHint')}</Text>
          </View>
          <Message text={message?.text ?? null} tone={message?.tone} />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Button title={t('media.images.send')} icon="cloud-upload-outline" busy={busy === 'upload'} disabled={!file} onPress={() => void upload()} />
          </View>
        </View>
      )}
    </Modal>
  );
}
