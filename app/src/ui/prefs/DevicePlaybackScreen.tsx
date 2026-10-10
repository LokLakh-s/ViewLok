// "Lecture sur cet appareil" of "Réglages": the player's settings the administrator chose among jellyfin-web's on
// 10/10/2026 - the quality at home and away and the largest picture, what to do with each kind of media segment, the
// cinema mode. This device's own, as in jellyfin-web; applied from the next video (lib/playback/devicePrefs.ts). How
// subtitles look moved to Réglages › Sous-titres on 21/10/2026 (ui/prefs/SubtitleStyle.tsx): a link says so.
// The bricks may add blocks of their own (bricks/types.ts, DeviceSection).

import { useState } from 'react';
import { Text } from 'react-native';
import { bricks } from '@/bricks/installed';
import { num, t, type Key } from '@/i18n';
import { prefsHrefs } from '@/lib/nav';
import { MAX_WIDTHS, QUALITY_CAPS, readDevicePrefs, SEGMENT_TYPES, updateDevicePrefs, type DevicePlayerPrefs } from '@/lib/playback/devicePrefs';
import { LinkBox } from '../LinkBox';
import { CheckField } from '../admin/settings/inputs';
import { Columns } from '../Columns';
import { colors, font, space } from '../theme';
import { actionOptions, Block, Choose } from './deviceParts';
import { PrefsPage } from './PrefsPage';

/** The bricks' blocks, with their hooks (the list never changes while the app runs). */
const SECTIONS = bricks.flatMap((b) => (b.deviceSection ? [{ name: b.name, ...b.deviceSection }] : []));

export function DevicePlaybackScreen() {
  const [prefs, setPrefs] = useState<DevicePlayerPrefs>(() => readDevicePrefs());
  const [saved, setSaved] = useState(false);
  const shown = SECTIONS.map((x) => x.useShown());
  const change = (patch: Partial<DevicePlayerPrefs>) => { setPrefs(updateDevicePrefs(patch)); setSaved(true); };
  const capOptions = [{ value: 0, label: t('player.auto') }, ...QUALITY_CAPS.map((c) => ({ value: c, label: t('player.bitrate', { value: num(c / 1_000_000, { maximumFractionDigits: 1 }) }) }))];
  const setCap = (where: 'home' | 'away', v: number) => change({ maxBitrate: { ...prefs.maxBitrate, [where]: v || null } });
  return (
    <PrefsPage title={t('prefs.device.title')} subtitle={t('prefs.device.intro')} wide>
      {saved ? <Text role="status" style={{ color: colors.textDim, fontSize: font.small + 1 }}>{t('prefs.device.saved')}</Text> : null}
      {/* Side by side as the room allows (21/10/2026). */}
      <Columns min={420} max={2} gap={space.lg}>
        <Block title={t('prefs.device.quality')} intro={t('prefs.device.qualityIntro')}>
          <Choose label={t('prefs.device.home')} value={prefs.maxBitrate.home ?? 0} options={capOptions} onChange={(v) => setCap('home', v)} />
          <Choose label={t('prefs.device.away')} value={prefs.maxBitrate.away ?? 0} options={capOptions} onChange={(v) => setCap('away', v)} />
          <Choose label={t('prefs.device.maxWidth')} hint={t('prefs.device.maxWidthHint')} value={prefs.maxWidth}
            options={MAX_WIDTHS.map((w) => ({ value: w, label: t(`prefs.device.widths.${w === 0 ? 'auto' : w === -1 ? 'screen' : `w${w}`}` as Key) }))}
            onChange={(maxWidth) => change({ maxWidth })} />
        </Block>
        <Block title={t('prefs.device.segments')} intro={t('prefs.device.segmentsIntro')}>
          {SEGMENT_TYPES.map((type) => (
            <Choose key={type} label={t(`prefs.device.segmentTypes.${type}`)} value={prefs.segments[type]}
              options={actionOptions()}
              onChange={(action) => change({ segments: { ...prefs.segments, [type]: action } })} />
          ))}
        </Block>
        {SECTIONS.filter((_, i) => shown[i]).map(({ name, Section }) => <Section key={name} onSaved={() => setSaved(true)} />)}
        <Block title={t('prefs.device.cinema')}>
          <CheckField label={t('prefs.device.cinemaMode')} hint={t('prefs.device.cinemaHint')} checked={prefs.cinemaMode} onChange={(cinemaMode) => change({ cinemaMode })} />
        </Block>
        {/* The subtitles' style moved to Réglages › Sous-titres (21/10/2026): said where it was. */}
        <Block title={t('prefs.device.subtitles')}>
          <LinkBox href={prefsHrefs.subtitles} style={{ alignSelf: 'flex-start' }}>
            <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '600' }}>{t('prefs.device.subtitlesMoved')} ›</Text>
          </LinkBox>
        </Block>
      </Columns>
    </PrefsPage>
  );
}
