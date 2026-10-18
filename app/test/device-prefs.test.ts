import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, maxWidthFor, parsePrefs, readDevicePrefs, subtitleCss, subtitleMargin, subtitlePlace, updateDevicePrefs } from '@/lib/playback/devicePrefs';
import { withMaxWidth, withStyledSubtitlesAsText, type DeviceProfile } from '@/lib/playback/profile';
import { memoryStore } from '@/lib/storage';

test('this device\'s player settings: ViewLok\'s former behaviour by default; anything unknown back to it', () => {
  assert.deepEqual(readDevicePrefs(memoryStore()), DEFAULT_PREFS);
  assert.deepEqual(DEFAULT_PREFS.segments, { Intro: 'AskToSkip', Preview: 'AskToSkip', Recap: 'AskToSkip', Commercial: 'None', Outro: 'AskToSkip' });
  const odd = parsePrefs({ maxWidth: 1234, cinemaMode: 'yes', subtitles: { size: 'huge', color: 'red', background: 'box', vertical: 140, horizontal: 'left' }, segments: { Intro: 'Skip', Outro: 'Later' } });
  assert.equal(odd.maxWidth, 0);
  assert.equal(odd.cinemaMode, false);
  assert.deepEqual([odd.subtitles.size, odd.subtitles.color, odd.subtitles.background, odd.subtitles.vertical, odd.subtitles.horizontal], ['normal', '#ffffff', 'box', 5, 50]);
  assert.deepEqual([odd.segments.Intro, odd.segments.Outro], ['Skip', 'AskToSkip']);
  // "Mon style partout" (21/10/2026): on unless turned off, settings kept before it included.
  assert.equal(odd.ownStyleEverywhere, true);
  assert.equal(parsePrefs({ ownStyleEverywhere: false }).ownStyleEverywhere, false);
});

test('"Mon style partout": ASS and SSA asked as files beside the video; off, the profile as it is', () => {
  const profile = { SubtitleProfiles: [{ Format: 'vtt', Method: 'External' }] } as DeviceProfile;
  assert.equal(withStyledSubtitlesAsText(profile, false), profile);
  assert.deepEqual(withStyledSubtitlesAsText(profile, true).SubtitleProfiles.map((p) => p.Format), ['vtt', 'ass', 'ssa']);
  assert.deepEqual(profile.SubtitleProfiles.length, 1, 'not changed in place');
});

test('a change keeps the rest', () => {
  const store = memoryStore();
  updateDevicePrefs({ cinemaMode: true }, store);
  const next = updateDevicePrefs({ maxWidth: 1920 }, store);
  assert.equal(next.cinemaMode, true);
  assert.deepEqual(readDevicePrefs(store), next);
});

test('subtitles: jellyfin-web\'s sizes over ViewLok\'s, colours as the lines\' variables, placed by the space around them', () => {
  const look = { ...DEFAULT_PREFS.subtitles };
  const css = subtitleCss(look, 30);
  assert.equal(css.fontSize, 30);
  assert.equal(css['--cue-bg'], 'rgba(0, 0, 0, 0.6)', 'ViewLok\'s box by default');
  assert.equal(subtitleCss({ ...look, size: 'larger', background: 'transparent', weight: 'bold' }, 30).fontSize, Math.round(30 * 2 / 1.36));
  assert.equal(subtitleCss({ ...look, background: 'transparent' }, 30)['--cue-bg'], 'transparent');
  // At ViewLok's usual place: the free space mostly above; at the very top or bottom, none on that side; centred across.
  assert.deepEqual(subtitlePlace(look), { above: 0.95, below: 0.05, left: 0.5, right: 0.5 });
  assert.deepEqual(subtitlePlace({ vertical: 100, horizontal: 0 }), { above: 0, below: 1, left: 0, right: 1 });
  assert.deepEqual(subtitlePlace({ vertical: -5, horizontal: 130 }), { above: 1, below: 0, left: 1, right: 0 });
  // The usual place, on a 1440 × 810 picture with one line of 53 px: 6 % of the picture above its bottom, as before 0.21.0.
  const m = subtitleMargin(810);
  assert.equal(m, 12);
  assert.ok(Math.abs(m + 0.05 * (810 - 2 * m - 53) - 0.06 * 810) < 1);
  assert.equal(subtitleMargin(200), 8, 'never under 8 px');
});

test('subtitles\' place before 0.21.0 (lines above the usual one, or the top): about the same height on the new slider', () => {
  const at = (position: unknown) => parsePrefs({ subtitles: { position } }).subtitles;
  assert.deepEqual([at(0).vertical, at(2).vertical, at(6).vertical, at('top').vertical, at(undefined).vertical], [5, 19, 47, 100, 5]);
  assert.equal(at('top').horizontal, 50);
  assert.equal(parsePrefs({ subtitles: { vertical: 30.4, horizontal: 0, position: 'top' } }).subtitles.vertical, 30, 'the new value first');
  assert.equal('position' in at(2), false);
});

test('the largest picture: none, the screen\'s, or a width, as a condition on each video codec', () => {
  assert.equal(maxWidthFor({ maxWidth: 0 }, 3840), null);
  assert.equal(maxWidthFor({ maxWidth: -1 }, 2879.6), 2880);
  assert.equal(maxWidthFor({ maxWidth: 1280 }, 3840), 1280);
  const profile = { CodecProfiles: [{ Type: 'Video', Codec: 'h264', Conditions: [] }, { Type: 'Video', Codec: 'hevc', Conditions: [] }] } as unknown as DeviceProfile;
  assert.equal(withMaxWidth(profile, null), profile);
  assert.deepEqual(withMaxWidth(profile, 1280).CodecProfiles.map((c) => c.Conditions), [
    [{ Condition: 'LessThanEqual', Property: 'Width', Value: '1280', IsRequired: false }],
    [{ Condition: 'LessThanEqual', Property: 'Width', Value: '1280', IsRequired: false }],
  ]);
});

test('the subtitles\' look as the player\'s menu offers it: each part\'s choices, the current one marked, each a change', async () => {
  const { setLang } = await import('@/i18n');
  const { DEFAULT_LOOK } = await import('@/lib/playback/devicePrefs');
  const { isDefaultLook, lookGroups, lookSliders, lookSummary } = await import('@/lib/playback/subtitleLookChoices');
  setLang('fr');
  const look = { ...DEFAULT_LOOK, size: 'large' as const, color: '#ffff00', background: 'transparent' };
  const groups = lookGroups(look);
  assert.deepEqual(groups.map((g) => g.key), ['size', 'color', 'background', 'shadow', 'font']);
  assert.deepEqual(groups.map((g) => g.choices.filter((c) => c.selected).map((c) => c.key)), [['large'], ['#ffff00'], ['transparent'], ['dropshadow'], ['default']]);
  // The choices that say no words: the group's value does.
  assert.deepEqual(groups.map((g) => g.value), ['Grande', 'Jaune', 'Transparent', 'Ombre portée', 'Par défaut']);
  const background = groups.find((g) => g.key === 'background')!;
  assert.deepEqual(background.choices.slice(0, 3).map((c) => [c.label, c.swatch ?? null]), [['Cadre sombre (par défaut)', 'rgba(0, 0, 0, 0.6)'], ['Transparent', 'transparent'], ['Blanc', '#ffffff']]);
  assert.deepEqual(groups.find((g) => g.key === 'font')!.choices.map((c) => c.glyph), ['Aa', 'Aa', 'Aa', 'Aa', 'Aa', 'Aa', 'Aa']);
  const [vertical, horizontal] = lookSliders({ ...look, vertical: 0, horizontal: 37 });
  assert.deepEqual([vertical!.valueText, horizontal!.valueText], ['Tout en bas', '37 %']);
  assert.deepEqual(lookSliders(DEFAULT_LOOK).map((s) => s.valueText), ['Habituelle', 'Au centre']);
  assert.deepEqual(vertical!.patch(99.6), { vertical: 100 });
  assert.equal(lookSummary(look), 'Grande · Jaune · Transparent');
  assert.equal(isDefaultLook(DEFAULT_LOOK), true);
  assert.equal(isDefaultLook(look), false);
});
