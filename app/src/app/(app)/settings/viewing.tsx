// "Visionnage": the member's viewing preferences, as JellyCrowd 1.6's page (Web/viewing.js) offers
// them, served by ViewLok's server (lib/jellycrowd/viewing.ts): the preferred version (VO, VF,
// VOSTFR) and the subtitle languages, each when the administrator offers it, then what the member
// removed from "Reprendre" and "À suivre", to put back. Reached from the account menu while ViewLok's
// server answers.

import { useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { jellycrowd } from '@/lib/jellycrowd';
import { continueWatchingApi, type HiddenResumeEntry } from '@/lib/jellycrowd/continueWatching';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { discoverHref, myMediaHref } from '@/lib/jellycrowd/routes';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import {
  MAX_SUBTITLE_LANGUAGES, SUBTITLE_LANGUAGES, toggleSubtitleLanguage, versionLabelKey, VERSIONS, viewingApi, type ViewingPrefsDto,
} from '@/lib/jellycrowd/viewing';
import { useAsync } from '@/lib/useAsync';
import { Message, SelectField, TextButton, type Tone } from '@/ui/jellycrowd/member/Fields';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { Body, Button, ErrorBox, Loading, SectionTitle, type PressState } from '@/ui/kit';
import { colors, font, pill, radius, space } from '@/ui/theme';
import { Columns } from '@/ui/Columns';

const languageName = (code: string) => {
  const key = `member.viewing.languages.${code}` as Key;
  const name = t(key);
  return name === key ? code : name;
};

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View role="group" aria-label={title} style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <SectionTitle>{title}</SectionTitle>
      {hint ? <Body dim>{hint}</Body> : null}
      {children}
    </View>
  );
}

/** One choice of a radio group: its dot and its label. */
function Choice({ label, checked, onPress }: { label: string; checked: boolean; onPress(): void }) {
  return (
    <Pressable role="radio" aria-checked={checked} accessibilityLabel={label} onPress={onPress}
      style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.xs,
        borderRadius: radius.sm, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
      <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: checked ? colors.accent : colors.textDim, alignItems: 'center', justifyContent: 'center' }}>
        {checked ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
      </View>
      <Text style={{ color: colors.text, fontSize: font.body }}>{label}</Text>
    </Pressable>
  );
}

function PreferencesForm({ prefs }: { prefs: ViewingPrefsDto }) {
  const [version, setVersion] = useState(String(prefs.LanguagePreference ?? ''));
  const [subtitles, setSubtitles] = useState<string[]>(prefs.SubtitleLanguages ?? []);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  const dub = prefs.DubLanguage;
  const versionLabel = (v: string) => t(versionLabelKey(v, dub), { language: languageName(dub) });

  if (!prefs.LanguagePreferencesAvailable && !prefs.SubtitleDownloadsAvailable) return <Body dim>{t('member.viewing.nothingOffered')}</Body>;

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const saved = await viewingApi.save(jellycrowd, { LanguagePreference: version, SubtitleLanguages: subtitles });
      setVersion(String(saved.LanguagePreference ?? ''));
      setSubtitles(saved.SubtitleLanguages ?? []);
      setMessage({ text: t('member.viewing.saved'), tone: 'ok' });
    } catch {
      setMessage({ text: t('member.viewing.failed'), tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const remaining = SUBTITLE_LANGUAGES.filter((c) => !subtitles.includes(c));
  return (
    <View style={{ gap: space.lg }}>
      {prefs.LanguagePreferencesAvailable ? (
        <Group title={t('member.viewing.versionGroup')} hint={t('member.viewing.versionHint')}>
          <View role="radiogroup" aria-label={t('member.viewing.versionGroup')} style={{ gap: 2 }}>
            {VERSIONS.map((v) => <Choice key={v || 'none'} label={versionLabel(v)} checked={version === v} onPress={() => { setVersion(v); setMessage(null); }} />)}
          </View>
          <Body dim>{t('member.viewing.playbackNote')}</Body>
        </Group>
      ) : null}
      {prefs.SubtitleDownloadsAvailable ? (
        <Group title={t('member.viewing.subtitlesGroup')} hint={t('member.viewing.subtitlesHint')}>
          {subtitles.length ? (
            <View role="list" aria-label={t('member.viewing.subtitlesGroup')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {subtitles.map((code) => (
                <View key={code} role="listitem">
                  <Pressable accessibilityRole="button" accessibilityLabel={t('member.viewing.subtitlesRemove', { language: languageName(code) })}
                    onPress={() => { setSubtitles(toggleSubtitleLanguage(subtitles, code)); setMessage(null); }}
                    style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingLeft: space.md, paddingRight: space.sm,
                      borderRadius: pill(999), backgroundColor: hovered ? colors.surfaceHigh : colors.bg, borderWidth: 1, borderColor: colors.border })}>
                    <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{languageName(code)}</Text>
                    <Ionicons name="close" size={14} color={colors.textDim} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          {subtitles.length < MAX_SUBTITLE_LANGUAGES ? (
            <SelectField label={t('member.viewing.subtitlesAdd')} value=""
              onChange={(code) => { if (code) { setSubtitles(toggleSubtitleLanguage(subtitles, code)); setMessage(null); } }}
              options={[{ value: '', label: t('member.viewing.subtitlesAdd') }, ...remaining.map((c) => ({ value: c, label: languageName(c) }))]} />
          ) : <Body dim>{t('member.viewing.subtitlesFull')}</Body>}
        </Group>
      ) : null}
      <View style={{ flexDirection: 'row' }}>
        <Button icon="save-outline" title={t('member.common.save')} busy={saving} onPress={() => void save()} />
      </View>
      <Message text={message?.text ?? null} tone={message?.tone} />
    </View>
  );
}

function RemovedList() {
  const removed = useAsync((signal) => continueWatchingApi.hidden(jellycrowd, signal), []);
  const [entries, setEntries] = useState<HiddenResumeEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (removed.data) setEntries(removed.data); }, [removed.data]);
  if (!entries) return removed.error ? <ErrorBox message={catalogErrorMessage(removed.error)} onRetry={removed.reload} /> : <Loading />;
  const putBack = async (entry: HiddenResumeEntry) => {
    setFailed(false);
    try {
      await continueWatchingApi.unhide(jellycrowd, entry.ItemId);
      setEntries((list) => (list ?? []).filter((e) => e.ItemId !== entry.ItemId));
    } catch {
      setFailed(true);
    }
  };
  return (
    <Group title={t('member.viewing.continueGroup')} hint={t('member.viewing.continueHint')}>
      {entries.length ? (
        <View role="list" aria-label={t('member.viewing.continueGroup')} style={{ gap: space.sm }}>
          {entries.map((e) => (
            <View key={e.ItemId} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body }}>{e.Title}</Text>
              <TextButton title={t('member.viewing.continueRestore')} label={t('member.viewing.continueRestoreLabel', { title: e.Title })} icon="arrow-undo-outline"
                onPress={() => void putBack(e)} />
            </View>
          ))}
        </View>
      ) : <Body dim>{t('member.viewing.continueEmpty')}</Body>}
      <Message text={failed ? t('member.viewing.continueFailed') : null} tone="error" />
    </Group>
  );
}

function ViewingContent() {
  const prefs = useAsync((signal) => viewingApi.mine(jellycrowd, signal), []);
  return (
    // The preferences and the titles to put back side by side as the room allows (asked 02/10/2026).
    <Columns min={560} max={2} gap={space.lg}>
      {prefs.data ? <PreferencesForm prefs={prefs.data} /> : prefs.error ? <ErrorBox message={catalogErrorMessage(prefs.error)} onRetry={prefs.reload} /> : <Loading />}
      <RemovedList />
    </Columns>
  );
}

export default function ViewingSettingsScreen() {
  const { access, retry } = useCatalogAccess();
  return (
    <MemberPage title={t('member.viewing.title')} intro={t('member.viewing.intro')} access={access} retry={retry}
      links={[{ href: myMediaHref, title: t('member.nav.myMedia'), icon: 'library-outline' }, { href: discoverHref(), title: t('catalog.nav.discover'), icon: 'compass-outline' }]}>
      {access.kind === 'visible' ? <ViewingContent /> : null}
    </MemberPage>
  );
}
