// The "Réglages" section: JellyCrowd's "Configurations" tab and its sub-tabs
// (Web/admin.js:367-376). Each form sub-tab loads the configuration, edits a draft, and
// saves only what changed (read-modify-write). Général starts with the two emergency
// switches; Notifications and Téléchargement end with their tests; Diagnostics runs the
// checks and downloads the backup.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import type { Href } from 'expo-router';
import { brickGeneralFields, brickRadarrFolders } from '@/bricks/installed';
import { t } from '@/i18n';
import {
  diagnostics, exportBackup, loadConfig, servarrResources, testDownload, testNotification, type DiagnosticResult, type ServarrResources, type TestResult,
} from '@/lib/jellycrowd/admin/settings/api';
import type { ConfigSnapshot } from '@/lib/jellycrowd/admin/settings/config';
import { downloadGroups, generalGroups, SETTINGS_TABS, TAB_FIELDS, TEST_CHANNELS, type FormTab, type SettingsTab } from '@/lib/jellycrowd/admin/settings/fields';
import { fieldsIn, type FieldGroup, type SecretDraft } from '@/lib/jellycrowd/admin/settings/form';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import { adminErrorMessage, adminFailure } from '@/lib/jellycrowd/admin/errors';
import { adminHref } from '@/lib/jellycrowd/admin/routes';
import { useAsync } from '@/lib/useAsync';
import { LinkBox } from '../../LinkBox';
import { Loading } from '../../kit';
import { colors, font, radius, space, themed } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Actions, Badge, SmallButton } from '../controls';
import { LoadError, Refusal } from '../Shell';
import { ConfigForm, useConfigForm, type ConfigFormState } from './ConfigForm';
import { SaveBar, SettingsCard, TabbedPage, type BarMessage } from './Frame';
import { IntrosCard } from './IntrosCard';
import { UnownedCard } from './UnownedCard';
import { useSave } from './useSave';

export const settingsHref = (tab: SettingsTab) => `/admin/settings/${tab}` as Href;

function SettingsFrame({ tab, children, footer }: { tab: SettingsTab; children: ReactNode; footer?: ReactNode }) {
  return (
    <TabbedPage title={t('settings.title')} subtitle={t('settings.subtitle')} tabsLabel={t('settings.tabsLabel')} current={tab} footer={footer}
      tabs={SETTINGS_TABS.map((id) => ({ id, href: settingsHref(id), label: t(`settings.tabs.${id}`) }))}>
      {children}
    </TabbedPage>
  );
}

/** What a tab's extras get: the form, and a way to save other settings than the form's. */
export interface TabContext {
  form: ConfigFormState;
  snapshot: ConfigSnapshot;
  /** The form has changes not saved yet (tests use the saved configuration). */
  dirty: boolean;
  saveOthers: ReturnType<typeof useSave>['save'];
  setMessage(message: BarMessage | null): void;
}

/** Général with the bricks' settings, Téléchargement with their Radarr folders. */
const BRICKS_IN: Partial<Record<FormTab, FieldGroup[]>> = { general: generalGroups(brickGeneralFields), download: downloadGroups(brickRadarrFolders) };

function FormTab({ tab, snapshot, setSnapshot, reload, top, after, bottom, servarr }: {
  tab: FormTab;
  snapshot: ConfigSnapshot;
  setSnapshot(s: ConfigSnapshot): void;
  reload(): void;
  top?(ctx: TabContext): ReactNode;
  after?(groupId: string, ctx: TabContext): ReactNode;
  bottom?(ctx: TabContext): ReactNode;
  servarr?: Partial<Record<'radarr' | 'sonarr', ServarrResources | null>>;
}) {
  const keepEdits = useRef(false);
  const saver = useSave(setSnapshot, reload);
  const clear = useCallback(() => saver.setMessage(null), [saver.setMessage]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => fieldsIn(BRICKS_IN[tab] ?? TAB_FIELDS[tab], snapshot), [tab, snapshot]);
  const form = useConfigForm(groups, snapshot, clear, keepEdits);
  const changes = form.result.changed.length;
  const invalid = Object.keys(form.result.errors).length > 0;
  const saveOthers: TabContext['saveOthers'] = useCallback((ops, okText) => {
    keepEdits.current = true;
    return saver.save(ops, okText).then((r) => {
      if (!r) keepEdits.current = false;
      return r;
    });
  }, [saver.save]); // eslint-disable-line react-hooks/exhaustive-deps
  const ctx: TabContext = { form, snapshot, dirty: changes > 0, saveOthers, setMessage: saver.setMessage };
  return (
    <SettingsFrame tab={tab} footer={(
      <SaveBar changes={changes} invalid={invalid} busy={saver.busy} message={saver.message}
        onSave={() => void saver.save(form.result.ops)} onDiscard={() => { form.discard(); saver.setMessage(null); }} />
    )}>
      {top?.(ctx)}
      <ConfigForm groups={groups} form={form} after={after ? (id) => after(id, ctx) : undefined} servarr={servarr} />
      {bottom?.(ctx)}
    </SettingsFrame>
  );
}

/** A form sub-tab: loads the configuration (its secrets redacted), then the form. */
export function FormTabScreen(props: Omit<Parameters<typeof FormTab>[0], 'snapshot' | 'setSnapshot' | 'reload'>) {
  const load = useAsync((signal) => loadConfig(settingsTransport, signal), []);
  const [snapshot, setSnapshot] = useState<ConfigSnapshot | null>(null);
  useEffect(() => { if (load.data) setSnapshot(load.data); }, [load.data]);
  if (load.error && adminFailure(load.error) === 'forbidden') return <Refusal />;
  if (snapshot) return <FormTab {...props} snapshot={snapshot} setSnapshot={setSnapshot} reload={load.reload} />;
  return (
    <SettingsFrame tab={props.tab}>
      {load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />}
    </SettingsFrame>
  );
}

// ---- Général: the emergency switches (Configuration/configPage.html)

function SwitchRow({ title, on, onText, offText, busy, onToggle }: {
  title: string; on: boolean; onText: string; offText: string; busy: boolean; onToggle(): void;
}) {
  return (
    <View role="group" aria-label={title} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 240, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
          <Badge tone={on ? 'gold' : 'neutral'} text={on ? t('settings.emergency.stateOn') : t('settings.emergency.stateOff')} />
        </View>
        <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{on ? onText : offText}</Text>
      </View>
      <SmallButton title={on ? t('settings.emergency.turnOff') : t('settings.emergency.turnOn')} kind={on ? 'secondary' : 'primary'} busy={busy}
        label={`${on ? t('settings.emergency.turnOff') : t('settings.emergency.turnOn')} : ${title}`} onPress={onToggle} />
    </View>
  );
}

function EmergencyCard({ ctx }: { ctx: TabContext }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const hidden = ctx.snapshot.HiddenFromUsers === true;
  const toggle = async (key: 'HiddenFromUsers', to: boolean) => {
    // Hiding JellyCrowd from every member is asked first.
    if (key === 'HiddenFromUsers' && to) {
      const ok = await confirm.ask({ title: t('settings.confirm.hideTitle'), message: t('settings.confirm.hideMessage'), confirmLabel: t('settings.confirm.hideConfirm'), danger: true });
      if (!ok) return;
    }
    setBusy(key);
    const okText = to ? t('settings.emergency.configModeSaved.on') : t('settings.emergency.configModeSaved.off');
    await ctx.saveOthers([{ kind: 'set', key, from: ctx.snapshot[key], to }], okText);
    setBusy(null);
  };
  return (
    <SettingsCard heading={t('settings.emergency.title')} intro={t('settings.emergency.intro')}>
      <SwitchRow title={t('settings.emergency.configMode')} on={hidden} onText={t('settings.emergency.configModeOn')} offText={t('settings.emergency.configModeOff')}
        busy={busy === 'HiddenFromUsers'} onToggle={() => void toggle('HiddenFromUsers', !hidden)} />
      {confirm.element}
    </SettingsCard>
  );
}

export const GeneralScreen = () => <FormTabScreen tab="general" top={(ctx) => <EmergencyCard ctx={ctx} />} />;
// Médias sans propriétaire: after the retention block, with ViewLok's server only (its setting is not JellyCrowd's).
export const RequestsScreen = () => (
  <FormTabScreen tab="requests" after={(id, ctx) => (id === 'retention' && 'UnownedCleanupLibraryIds' in ctx.snapshot ? <UnownedCard ctx={ctx} /> : null)} />
);
// The intros' videos under their switches (IntrosCard).
export const AppearanceScreen = () => <FormTabScreen tab="appearance" after={(id) => (id === 'intros' ? <IntrosCard /> : null)} />;

// ---- tests (Notifications, Téléchargement): they use the SAVED configuration

type TestState = { state: 'running' } | ({ state: 'done' } & TestResult);

function TestLine({ name, state }: { name: string; state: TestState | undefined }) {
  if (!state) return null;
  const text = state.state === 'running' ? t('settings.tests.running', { name })
    : state.ok ? t('settings.tests.ok', { name }) : t('settings.tests.failed', { name, detail: state.detail });
  const color = state.state === 'running' ? colors.textDim : state.ok ? colors.accent : colors.danger;
  return <Text role={state.state === 'done' && !state.ok ? 'alert' : 'status'} style={{ color, fontSize: font.small + 1, lineHeight: 20 }}>{text}</Text>;
}

function useTests() {
  const [results, setResults] = useState<Record<string, TestState>>({});
  const run = async (id: string, test: () => Promise<TestResult>) => {
    setResults((r) => ({ ...r, [id]: { state: 'running' } }));
    try {
      const result = await test();
      setResults((r) => ({ ...r, [id]: { state: 'done', ...result } }));
    } catch (e) {
      setResults((r) => ({ ...r, [id]: { state: 'done', ok: false, detail: adminErrorMessage(e, true) } }));
    }
  };
  return { results, run };
}

function NotificationTests({ ctx }: { ctx: TabContext }) {
  const tests = useTests();
  return (
    <SettingsCard heading={t('settings.tests.title')} intro={t('settings.tests.hint')}>
      {ctx.dirty && <Text role="status" style={{ color: colors.gold, fontSize: font.small + 1 }}>{t('settings.tests.unsaved')}</Text>}
      <Actions>
        {TEST_CHANNELS.map((c) => (
          <SmallButton key={c.channel} title={c.text} icon="paper-plane-outline" label={t('settings.tests.run', { name: c.text })}
            busy={tests.results[c.channel]?.state === 'running'} onPress={() => void tests.run(c.channel, () => testNotification(settingsTransport, c.channel))} />
        ))}
      </Actions>
      <View style={{ gap: space.xs }}>
        {TEST_CHANNELS.map((c) => <TestLine key={c.channel} name={c.text} state={tests.results[c.channel]} />)}
      </View>
    </SettingsCard>
  );
}

export const NotificationsScreen = () => <FormTabScreen tab="notifications" bottom={(ctx) => <NotificationTests ctx={ctx} />} />;

// ---- Téléchargement: "Connecter Radarr/Sonarr" and the backend's test

function ConnectRow({ service, name, ctx, onResources }: {
  service: 'radarr' | 'sonarr';
  name: string;
  ctx: TabContext;
  onResources(r: ServarrResources): void;
}) {
  const [state, setState] = useState<{ busy: boolean; text: string | null; ok: boolean }>({ busy: false, text: null, ok: true });
  const connect = async () => {
    setState({ busy: true, text: null, ok: true });
    const url = String(ctx.form.draft[service === 'radarr' ? 'RadarrUrl' : 'SonarrUrl'] ?? '');
    const key = ctx.form.draft[service === 'radarr' ? 'RadarrApiKey' : 'SonarrApiKey'] as SecretDraft;
    try {
      const answer = await servarrResources(settingsTransport, service, url, key);
      if (answer.ok) {
        onResources(answer.resources);
        const profiles = answer.resources.QualityProfiles.length + answer.resources.LanguageProfiles.length;
        setState({ busy: false, ok: true, text: t('settings.download.connected', { folders: answer.resources.RootFolders.length, profiles }) });
      } else {
        setState({ busy: false, ok: false, text: t('settings.download.failed', { detail: answer.detail }) });
      }
    } catch (e) {
      setState({ busy: false, ok: false, text: t('settings.download.failed', { detail: adminErrorMessage(e, true) }) });
    }
  };
  return (
    <View style={{ gap: space.xs }}>
      <Actions>
        <SmallButton title={t('settings.download.connect', { name })} icon="link-outline" busy={state.busy} onPress={() => void connect()} />
      </Actions>
      <Text role={state.ok ? 'status' : 'alert'} style={{ color: state.text ? (state.ok ? colors.accent : colors.danger) : colors.textDim, fontSize: font.small, lineHeight: 19 }}>
        {state.text ?? t('settings.download.notConnected')}
      </Text>
    </View>
  );
}

function BackendTest({ ctx }: { ctx: TabContext }) {
  const tests = useTests();
  const name = t('settings.download.testBackend');
  const state = tests.results.backend;
  return (
    <SettingsCard heading={t('settings.tests.title')} intro={t('settings.tests.hint')}>
      {ctx.dirty && <Text role="status" style={{ color: colors.gold, fontSize: font.small + 1 }}>{t('settings.tests.unsaved')}</Text>}
      <Actions>
        <SmallButton title={name} icon="paper-plane-outline" busy={state?.state === 'running'} onPress={() => void tests.run('backend', () => testDownload(settingsTransport))} />
      </Actions>
      {state?.state === 'done' && state.ok
        ? <Text role="status" style={{ color: colors.accent, fontSize: font.small + 1 }}>{t('settings.download.backendOk')}</Text>
        : <TestLine name={name} state={state} />}
    </SettingsCard>
  );
}

export function DownloadScreen() {
  const [servarr, setServarr] = useState<Partial<Record<'radarr' | 'sonarr', ServarrResources | null>>>({});
  return (
    <FormTabScreen tab="download" servarr={servarr}
      after={(id, ctx) => (id === 'radarr' || id === 'sonarr'
        ? <ConnectRow service={id} name={id === 'radarr' ? 'Radarr' : 'Sonarr'} ctx={ctx} onResources={(r) => setServarr((s) => ({ ...s, [id]: r }))} />
        : null)}
      bottom={(ctx) => <BackendTest ctx={ctx} />} />
  );
}

// ---- Diagnostics (Web/admin.js:683-754)

const STATUS_ICONS: Record<string, { icon: string; color: string }> = themed(() => ({
  ok: { icon: '✓', color: colors.accent },
  warning: { icon: '!', color: colors.gold },
  error: { icon: '✕', color: colors.danger },
  info: { icon: 'i', color: colors.textDim },
}));

function DiagnosticRow({ row }: { row: DiagnosticResult }) {
  const s = STATUS_ICONS[row.Status] ?? STATUS_ICONS.info!;
  const status = (['ok', 'warning', 'error', 'info'] as const).includes(row.Status as 'ok') ? t(`settings.diagnostics.statuses.${row.Status as 'ok'}`) : row.Status;
  return (
    <View role="listitem" aria-label={`${row.Name} : ${status}`}
      style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border, alignItems: 'flex-start' }}>
      <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${s.color}22`, borderWidth: 1, borderColor: s.color }}>
        <Text style={{ color: s.color, fontSize: font.small, fontWeight: '800' }}>{s.icon}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{row.Name} <Text style={{ color: s.color, fontWeight: '600', fontSize: font.small }}>· {status}</Text></Text>
        <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{row.Detail}</Text>
      </View>
    </View>
  );
}

/** Saves a text as a file (web): a temporary link to a Blob. */
function saveFile(name: string, text: string): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DiagnosticsScreen() {
  const load = useAsync((signal) => diagnostics(settingsTransport, signal), []);
  const [backup, setBackup] = useState<{ busy: boolean; text: string | null; ok: boolean }>({ busy: false, text: null, ok: true });
  if (load.error && adminFailure(load.error) === 'forbidden') return <Refusal />;
  const download = async () => {
    setBackup({ busy: true, text: null, ok: true });
    try {
      const file = await exportBackup(settingsTransport);
      saveFile(file.fileName, file.text);
      setBackup({ busy: false, ok: true, text: t('settings.diagnostics.backupDone', { file: file.fileName }) });
    } catch (e) {
      setBackup({ busy: false, ok: false, text: adminErrorMessage(e, true) });
    }
  };
  return (
    <SettingsFrame tab="diagnostics">
      <SettingsCard heading={t('settings.tabs.diagnostics')} intro={t('settings.diagnostics.intro')}>
        <Actions>
          <SmallButton title={load.loading ? t('settings.diagnostics.running') : t('settings.diagnostics.run')} icon="pulse-outline" busy={load.loading} onPress={load.reload} />
        </Actions>
        {load.data && !load.loading
          ? (load.data.length
            ? <View role="list" aria-label={t('settings.tabs.diagnostics')}>{load.data.map((row) => <DiagnosticRow key={row.Name} row={row} />)}</View>
            : <Text style={{ color: colors.textDim }}>{t('settings.diagnostics.empty')}</Text>)
          : load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />}
      </SettingsCard>
      <SettingsCard heading={t('settings.diagnostics.backupTitle')} intro={t('settings.diagnostics.backupIntro')}>
        <Actions>
          <SmallButton title={t('settings.diagnostics.backup')} icon="download-outline" busy={backup.busy} onPress={() => void download()} />
        </Actions>
        {backup.text ? <Text role={backup.ok ? 'status' : 'alert'} style={{ color: backup.ok ? colors.accent : colors.danger, fontSize: font.small + 1 }}>{backup.text}</Text> : null}
      </SettingsCard>
      <SettingsCard heading={t('settings.diagnostics.cleanupTitle')} intro={t('settings.diagnostics.cleanupIntro')}>
        <View style={{ alignItems: 'flex-start' }}>
          <LinkBox href={adminHref('media')} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.xs + 2, paddingHorizontal: space.md,
            borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border }} hoverStyle={{ backgroundColor: colors.surfaceHigh }}>
            <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{t('settings.diagnostics.cleanupLink')}</Text>
          </LinkBox>
        </View>
      </SettingsCard>
    </SettingsFrame>
  );
}
