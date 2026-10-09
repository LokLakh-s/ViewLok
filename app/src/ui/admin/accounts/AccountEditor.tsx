// /admin/users/[id]: an account, as jellyfin-web's user page (Dashboard → Utilisateurs → a user): Profil (name, server
// access, management, live TV, playback, deletion, remote control, downloads, SyncPlay, the account), Accès
// (libraries, channels, devices), Contrôle parental (rating, unrated items, tags, schedule), Mot de passe. One draft
// for the first three, saved at once: the policy is read again just before and only what changed is put onto it
// (POST /Users/{id}/Policy replaces it whole), then the name (POST /Users). lib/jellyfin/accounts.ts.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { brickSignIn } from '@/bricks/installed';
import { locale, t } from '@/i18n';
import { adminErrorMessage, adminFailure } from '@/lib/jellycrowd/admin/errors';
import { virtualFolders } from '@/lib/jellycrowd/admin/settings/api';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import {
  accountsApi, DAYS, draftOf, guid, hasId, HOURS, hourLabel, planAccount, randomPassword, ratingChoices, SYNC_PLAY, tagsOf, toggled, UNRATED,
  type Account, type AccountDraft, type AccountPolicy, type DayOfWeek, type DeviceInfo, type NameId, type ParentalRating, type SyncPlayAccess,
} from '@/lib/jellyfin/accounts';
import { jellyfin } from '@/lib/jellyfin';
import { prefsHrefs } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { LinkBox } from '../../LinkBox';
import { Loading } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Badge, Checkbox, SelectMenu, SmallButton, SubTabs } from '../controls';
import { useNotice } from '../Notice';
import { AdminPage, LoadError, Refusal } from '../Shell';
import { SaveBar, SettingsCard, type BarMessage } from '../settings/Frame';
import { CheckField, FieldFrame, Input } from '../settings/inputs';
import { Columns } from '../../Columns';
import { Avatar } from './Avatar';

type Tab = 'profile' | 'access' | 'parental' | 'password';
const TABS: Tab[] = ['profile', 'access', 'parental', 'password'];
/** The policy's switches this page shows (each a checkbox with its jellyfin-web label). */
type Flag = 'EnableRemoteAccess' | 'IsAdministrator' | 'EnableCollectionManagement' | 'EnableSubtitleManagement' | 'EnableLyricManagement'
  | 'EnableLiveTvAccess' | 'EnableLiveTvManagement' | 'EnableMediaPlayback' | 'EnableAudioPlaybackTranscoding' | 'EnableVideoPlaybackTranscoding'
  | 'EnablePlaybackRemuxing' | 'ForceRemoteSourceTranscoding' | 'EnableContentDeletion' | 'EnableRemoteControlOfOtherUsers' | 'EnableSharedDeviceControl'
  | 'EnableContentDownloading' | 'IsDisabled' | 'IsHidden' | 'EnableAllFolders' | 'EnableAllChannels' | 'EnableAllDevices';

interface Loaded {
  account: Account;
  libraries: { id: string; name: string }[];
  ratings: ParentalRating[];
  devices: DeviceInfo[];
  channels: NameId[];
  authProviders: NameId[];
  resetProviders: NameId[];
}

async function loadEditor(id: string, signal: AbortSignal): Promise<Loaded> {
  const none = <T,>() => [] as T[];
  const [account, libraries, ratings, devices, channels, authProviders, resetProviders] = await Promise.all([
    accountsApi.get(jellyfin, id, signal),
    virtualFolders(settingsTransport, signal).catch(none<{ id: string; name: string }>),
    accountsApi.parentalRatings(jellyfin, signal).catch(none<ParentalRating>),
    accountsApi.devices(jellyfin, id, signal).catch(none<DeviceInfo>),
    accountsApi.channels(jellyfin, signal),
    accountsApi.authProviders(jellyfin, signal).catch(none<NameId>),
    accountsApi.resetProviders(jellyfin, signal).catch(none<NameId>),
  ]);
  return { account, libraries, ratings, devices, channels, authProviders, resetProviders };
}

const usersHref = '/admin/users' as Href;

export function AccountEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useAsync((signal) => loadEditor(String(id), signal), [id]);
  if (load.error) {
    if (adminFailure(load.error) === 'forbidden') return <Refusal />;
    return (
      <AdminPage title={t('admin.sections.users')}>
        <BackLink />
        {adminFailure(load.error) === 'missing' ? <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('settings.accounts.editor.notFound')}</Text>
          : <LoadError error={load.error} onRetry={load.reload} />}
      </AdminPage>
    );
  }
  if (!load.data) return <AdminPage title={t('admin.sections.users')}><BackLink /><Loading /></AdminPage>;
  return <Editor key={load.data.account.Id} loaded={load.data} />;
}

function BackLink() {
  return (
    <LinkBox href={usersHref} style={{ alignSelf: 'flex-start', paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border }}
      hoverStyle={{ backgroundColor: colors.surfaceHigh }}>
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>← {t('settings.accounts.editor.back')}</Text>
    </LinkBox>
  );
}

function Editor({ loaded }: { loaded: Loaded }) {
  const router = useRouter();
  const [account, setAccount] = useState(loaded.account);
  const [draft, setDraft] = useState<AccountDraft>(() => draftOf(loaded.account));
  const [tab, setTab] = useState<Tab>('profile');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<BarMessage | null>(null);
  const confirm = useConfirm();
  const notice = useNotice();
  const plan = useMemo(() => planAccount(account, draft), [account, draft]);
  const invalid = Object.keys(plan.errors).length > 0;

  const policy = draft.policy;
  const setPolicy = (patch: Partial<AccountPolicy>) => { setDraft((d) => ({ ...d, policy: { ...d.policy, ...patch } })); setMessage(null); };
  const setField = (patch: Partial<AccountDraft>) => { setDraft((d) => ({ ...d, ...patch })); setMessage(null); };
  const flag = (key: Flag, hint?: string) => (
    <CheckField key={key} label={t(`settings.accounts.editor.flags.${key}`)} hint={hint}
      checked={policy[key] === true} onChange={(v) => setPolicy({ [key]: v })} />
  );

  const refresh = async () => {
    const fresh = await accountsApi.get(jellyfin, account.Id);
    setAccount(fresh);
    setDraft(draftOf(fresh));
  };

  const save = async () => {
    if (invalid || plan.changes === 0) return;
    setBusy(true);
    try {
      // Read again just before: what changed here goes onto the latest policy, whatever else changed meanwhile.
      const latest = await accountsApi.get(jellyfin, account.Id);
      if (Object.keys(plan.policy).length) await accountsApi.setPolicy(jellyfin, latest.Id, { ...(latest.Policy ?? {}), ...plan.policy });
      if (plan.name) await accountsApi.update(jellyfin, { ...latest, Name: plan.name });
      await refresh();
      setMessage({ text: t('settings.accounts.editor.saved'), tone: 'ok' });
    } catch (e) {
      setMessage({ text: adminErrorMessage(e, true), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const name = account.Name ?? '';
    const ok = await confirm.ask({
      title: t('settings.accounts.removeTitle'), message: t('settings.accounts.removeMessage', { name }),
      confirmLabel: t('settings.accounts.removeConfirm'), danger: true,
    });
    if (!ok) return;
    try {
      await accountsApi.remove(jellyfin, account.Id);
      router.replace(usersHref);
    } catch (e) {
      notice.show(adminErrorMessage(e, true), 'error');
    }
  };

  const activity = account.LastActivityDate ? new Date(account.LastActivityDate) : null;
  const header = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
      <Avatar account={account} size={56} />
      <View style={{ gap: 4, flexShrink: 1 }}>
        <Text style={{ color: colors.text, fontSize: font.title - 4, fontWeight: '800' }}>{account.Name}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {account.Policy?.IsAdministrator ? <Badge tone="accent" text={t('settings.accounts.states.admin')} /> : null}
          {account.Policy?.IsDisabled ? <Badge tone="danger" text={t('settings.accounts.states.disabled')} /> : null}
          <Text style={{ color: colors.textDim, fontSize: font.small }}>
            {t('settings.accounts.editor.lastActivity', { date: activity ? activity.toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('settings.accounts.never') })}
          </Text>
        </View>
      </View>
    </View>
  );

  return (
    <AdminPage title={account.Name ?? t('admin.sections.users')} subtitle={t('settings.accounts.editor.subtitle')}
      footer={tab === 'password' ? undefined : (
        <SaveBar changes={plan.changes} invalid={invalid} busy={busy} message={message} onSave={() => void save()}
          onDiscard={() => { setDraft(draftOf(account)); setMessage(null); }} />
      )}>
      <BackLink />
      {header}
      <SubTabs<Tab> label={t('settings.accounts.editor.tabsLabel')} value={tab} onChange={setTab}
        tabs={TABS.map((x) => ({ value: x, label: t(`settings.accounts.editor.tabs.${x}`) }))} />
      {tab === 'profile' && <Profile draft={draft} plan={plan} loaded={loaded} flag={flag} setPolicy={setPolicy} setField={setField} onRemove={() => void remove()} />}
      {tab === 'access' && <Access policy={policy} loaded={loaded} flag={flag} setPolicy={setPolicy} />}
      {tab === 'parental' && <Parental policy={policy} ratings={loaded.ratings} setPolicy={setPolicy} />}
      {tab === 'password' && <Password account={account} onDone={refresh} notice={notice.show} confirm={confirm.ask} />}
      {confirm.element}
      {notice.element}
    </AdminPage>
  );
}

// ---- Profil

function Profile({ draft, plan, loaded, flag, setPolicy, setField, onRemove }: {
  draft: AccountDraft;
  plan: ReturnType<typeof planAccount>;
  loaded: Loaded;
  flag(key: Flag, hint?: string): ReactNode;
  setPolicy(p: Partial<AccountPolicy>): void;
  setField(p: Partial<AccountDraft>): void;
  onRemove(): void;
}) {
  const p = draft.policy;
  const invalid = { error: 'settings.accounts.editor.invalid' as const };
  const providers = (list: NameId[], key: 'AuthenticationProviderId' | 'PasswordResetProviderId', label: string) => (list.length > 1 ? (
    <FieldFrame label={label}>
      <SelectMenu label={label} value={String(p[key] ?? '')} onChange={(v) => setPolicy({ [key]: v })} placeholder={t('settings.choices.choose')}
        options={list.map((x) => ({ value: x.Id, label: x.Name ?? x.Id }))} />
    </FieldFrame>
  ) : null);
  return (
    <View style={{ gap: space.lg }}>
      <SettingsCard>
        <FieldFrame label={t('settings.accounts.editor.name')} error={plan.errors.name ? { error: 'settings.accounts.editor.nameMissing' } : null}>
          <Input label={t('settings.accounts.editor.name')} value={draft.name} onChangeText={(name) => setField({ name })} invalid={!!plan.errors.name} />
        </FieldFrame>
      </SettingsCard>
      {/* Two columns when the room allows: the page is long otherwise. */}
      <Columns min={460} max={2} gap={space.lg}>
        <SettingsCard heading={t('settings.accounts.editor.sections.server')}>
          {flag('EnableRemoteAccess')}
          {flag('IsAdministrator', brickSignIn() ? t('settings.accounts.editor.hints.IsAdministrator') : undefined)}
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.features')}>
          {flag('EnableCollectionManagement')}
          {flag('EnableSubtitleManagement')}
          {flag('EnableLyricManagement')}
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.liveTv')}>
          {flag('EnableLiveTvAccess')}
          {flag('EnableLiveTvManagement')}
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.playback')}>
          {flag('EnableMediaPlayback')}
          {flag('EnableAudioPlaybackTranscoding')}
          {flag('EnableVideoPlaybackTranscoding')}
          {flag('EnablePlaybackRemuxing')}
          {flag('ForceRemoteSourceTranscoding')}
          <FieldFrame label={t('settings.accounts.editor.bitrate')} hint={t('settings.accounts.editor.bitrateHint')} error={plan.errors.bitrate ? invalid : null}>
            <Input label={t('settings.accounts.editor.bitrate')} value={draft.bitrate} onChangeText={(bitrate) => setField({ bitrate })} numeric width={140} invalid={!!plan.errors.bitrate} />
          </FieldFrame>
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.deletion')}>
          {flag('EnableContentDeletion')}
          {!p.EnableContentDeletion && loaded.libraries.length > 0 && (
            <FolderList hint={t('settings.accounts.editor.hints.deletionFolders')} items={loaded.libraries} chosen={p.EnableContentDeletionFromFolders}
              onChange={(ids) => setPolicy({ EnableContentDeletionFromFolders: ids })} />
          )}
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.remoteControl')}>
          {flag('EnableRemoteControlOfOtherUsers')}
          {flag('EnableSharedDeviceControl')}
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.downloads')}>
          {flag('EnableContentDownloading')}
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.syncPlay')}>
          <SelectMenu label={t('settings.accounts.editor.sections.syncPlay')} value={p.SyncPlayAccess ?? 'CreateAndJoinGroups'}
            onChange={(v) => setPolicy({ SyncPlayAccess: v as SyncPlayAccess })} placeholder={t('settings.choices.choose')}
            options={SYNC_PLAY.map((v) => ({ value: v, label: t(`settings.accounts.editor.syncPlay.${v}`) }))} />
        </SettingsCard>
        <SettingsCard heading={t('settings.accounts.editor.sections.account')}>
          {flag('IsDisabled', t('settings.accounts.editor.hints.IsDisabled'))}
          {flag('IsHidden')}
          <FieldFrame label={t('settings.accounts.editor.lockout')} hint={t('settings.accounts.editor.lockoutHint')} error={plan.errors.lockout ? invalid : null}>
            <Input label={t('settings.accounts.editor.lockout')} value={draft.lockout} onChangeText={(lockout) => setField({ lockout })} numeric width={140} invalid={!!plan.errors.lockout} />
          </FieldFrame>
          <FieldFrame label={t('settings.accounts.editor.sessions')} hint={t('settings.accounts.editor.sessionsHint')} error={plan.errors.sessions ? invalid : null}>
            <Input label={t('settings.accounts.editor.sessions')} value={draft.sessions} onChangeText={(sessions) => setField({ sessions })} numeric width={140} invalid={!!plan.errors.sessions} />
          </FieldFrame>
          {providers(loaded.authProviders, 'AuthenticationProviderId', t('settings.accounts.editor.authProvider'))}
          {providers(loaded.resetProviders, 'PasswordResetProviderId', t('settings.accounts.editor.resetProvider'))}
        </SettingsCard>
      </Columns>
      <SettingsCard heading={t('settings.accounts.editor.sections.danger')}>
        <View style={{ alignSelf: 'flex-start' }}>
          <SmallButton title={t('settings.accounts.remove')} kind="danger" icon="trash-outline" onPress={onRemove} />
        </View>
      </SettingsCard>
    </View>
  );
}

/** "Only these …": a checkbox per item. */
function FolderList({ hint, items, chosen, onChange }: { hint: string; items: { id: string; name: string }[]; chosen: string[] | undefined; onChange(ids: string[]): void }) {
  return (
    <View role="group" aria-label={hint} style={{ gap: 2, marginLeft: 28 }}>
      <Text style={{ color: colors.textDim, fontSize: font.small }}>{hint}</Text>
      {items.map((x) => <Checkbox key={x.id} label={x.name} checked={hasId(chosen, x.id)} onChange={(on) => onChange(toggled(chosen, x.id, on))} />)}
    </View>
  );
}

// ---- Accès

function Access({ policy, loaded, flag, setPolicy }: {
  policy: AccountPolicy;
  loaded: Loaded;
  flag(key: Flag, hint?: string): ReactNode;
  setPolicy(p: Partial<AccountPolicy>): void;
}) {
  return (
    <View style={{ gap: space.lg }}>
      <SettingsCard heading={t('settings.accounts.editor.sections.libraries')}>
        {flag('EnableAllFolders')}
        {!policy.EnableAllFolders && (
          <FolderList hint={t('settings.accounts.editor.hints.libraries')} items={loaded.libraries} chosen={policy.EnabledFolders}
            onChange={(ids) => setPolicy({ EnabledFolders: ids })} />
        )}
      </SettingsCard>
      {loaded.channels.length > 0 && (
        <SettingsCard heading={t('settings.accounts.editor.sections.channels')}>
          {flag('EnableAllChannels')}
          {!policy.EnableAllChannels && (
            <FolderList hint={t('settings.accounts.editor.hints.channels')} items={loaded.channels.map((c) => ({ id: c.Id, name: c.Name ?? c.Id }))}
              chosen={policy.EnabledChannels} onChange={(ids) => setPolicy({ EnabledChannels: ids })} />
          )}
        </SettingsCard>
      )}
      <SettingsCard heading={t('settings.accounts.editor.sections.devices')}>
        {flag('EnableAllDevices')}
        {!policy.EnableAllDevices && (loaded.devices.length
          ? <FolderList hint={t('settings.accounts.editor.hints.devices')} items={loaded.devices.map((d) => ({ id: d.Id, name: [d.Name, d.AppName].filter(Boolean).join(' · ') || d.Id }))}
            chosen={policy.EnabledDevices} onChange={(ids) => setPolicy({ EnabledDevices: ids })} />
          : <Text style={{ color: colors.textDim, fontSize: font.small, marginLeft: 28 }}>{t('settings.accounts.editor.hints.noDevices')}</Text>)}
      </SettingsCard>
    </View>
  );
}

// ---- Contrôle parental

function Parental({ policy, ratings, setPolicy }: { policy: AccountPolicy; ratings: ParentalRating[]; setPolicy(p: Partial<AccountPolicy>): void }) {
  // The tags as typed (commas, spaces), the lists from them.
  const [allowed, setAllowed] = useState((policy.AllowedTags ?? []).join(', '));
  const [blocked, setBlocked] = useState((policy.BlockedTags ?? []).join(', '));
  useEffect(() => { setAllowed((policy.AllowedTags ?? []).join(', ')); setBlocked((policy.BlockedTags ?? []).join(', ')); }, [policy.AllowedTags === undefined]); // eslint-disable-line react-hooks/exhaustive-deps
  const choices = ratingChoices(ratings);
  const schedules = policy.AccessSchedules ?? [];
  const setSchedule = (i: number, patch: Partial<(typeof schedules)[number]>) =>
    setPolicy({ AccessSchedules: schedules.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const hours = HOURS.map((h) => ({ value: String(h), label: hourLabel(h) }));
  return (
    <View style={{ gap: space.lg }}>
      <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{t('settings.accounts.editor.parental.intro')}</Text>
      <SettingsCard heading={t('settings.accounts.editor.parental.maxRating')}>
        <SelectMenu label={t('settings.accounts.editor.parental.maxRating')} placeholder={t('settings.choices.choose')} minWidth={260}
          value={policy.MaxParentalRating == null ? '' : String(policy.MaxParentalRating)}
          onChange={(v) => setPolicy({ MaxParentalRating: v === '' ? null : Number(v) })}
          options={[{ value: '', label: t('settings.accounts.editor.parental.noLimit') }, ...choices.map((c) => ({ value: String(c.value), label: c.label }))]} />
        <View role="group" aria-label={t('settings.accounts.editor.parental.unrated')} style={{ gap: 2 }}>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('settings.accounts.editor.parental.unrated')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
            {UNRATED.map((u) => (
              <Checkbox key={u} label={t(`settings.accounts.editor.parental.unratedTypes.${u}` as 'settings.accounts.editor.parental.unratedTypes.Movie')}
                checked={(policy.BlockUnratedItems ?? []).includes(u)}
                onChange={(on) => setPolicy({ BlockUnratedItems: on ? [...(policy.BlockUnratedItems ?? []), u] : (policy.BlockUnratedItems ?? []).filter((x) => x !== u) })} />
            ))}
          </View>
        </View>
      </SettingsCard>
      <SettingsCard>
        <FieldFrame label={t('settings.accounts.editor.parental.allowedTags')} hint={t('settings.accounts.editor.parental.tagsHint')}>
          <Input label={t('settings.accounts.editor.parental.allowedTags')} value={allowed} onChangeText={(v) => { setAllowed(v); setPolicy({ AllowedTags: tagsOf(v) }); }} />
        </FieldFrame>
        <FieldFrame label={t('settings.accounts.editor.parental.blockedTags')} hint={t('settings.accounts.editor.parental.tagsHint')}>
          <Input label={t('settings.accounts.editor.parental.blockedTags')} value={blocked} onChangeText={(v) => { setBlocked(v); setPolicy({ BlockedTags: tagsOf(v) }); }} />
        </FieldFrame>
      </SettingsCard>
      <SettingsCard heading={t('settings.accounts.editor.parental.schedule')} intro={schedules.length ? undefined : t('settings.accounts.editor.parental.scheduleHint')}>
        {schedules.map((s, i) => (
          <View key={i} role="group" aria-label={`${t('settings.accounts.editor.parental.schedule')} ${i + 1}`}
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space.sm }}>
            <FieldFrame compact label={t('settings.accounts.editor.parental.day')}>
              <SelectMenu label={`${t('settings.accounts.editor.parental.day')} ${i + 1}`} value={s.DayOfWeek} minWidth={170} placeholder={t('settings.choices.choose')}
                onChange={(v) => setSchedule(i, { DayOfWeek: v as DayOfWeek })}
                options={DAYS.map((d) => ({ value: d, label: t(`settings.accounts.editor.parental.days.${d}`) }))} />
            </FieldFrame>
            <FieldFrame compact label={t('settings.accounts.editor.parental.from')}>
              <SelectMenu label={`${t('settings.accounts.editor.parental.from')} ${i + 1}`} value={String(s.StartHour)} minWidth={100} placeholder="-"
                onChange={(v) => setSchedule(i, { StartHour: Number(v) })} options={hours} />
            </FieldFrame>
            <FieldFrame compact label={t('settings.accounts.editor.parental.to')}>
              <SelectMenu label={`${t('settings.accounts.editor.parental.to')} ${i + 1}`} value={String(s.EndHour)} minWidth={100} placeholder="-"
                onChange={(v) => setSchedule(i, { EndHour: Number(v) })} options={hours} />
            </FieldFrame>
            <SmallButton title={t('settings.accounts.editor.parental.removeSchedule')} icon="close" kind="danger"
              onPress={() => setPolicy({ AccessSchedules: schedules.filter((_, k) => k !== i) })} />
          </View>
        ))}
        <View style={{ alignSelf: 'flex-start' }}>
          <SmallButton title={t('settings.accounts.editor.parental.addSchedule')} icon="add"
            onPress={() => setPolicy({ AccessSchedules: [...schedules, { DayOfWeek: 'Everyday', StartHour: 8, EndHour: 22 }] })} />
        </View>
      </SettingsCard>
    </View>
  );
}

// ---- Mot de passe

function Password({ account, onDone, notice, confirm }: {
  account: Account;
  onDone(): Promise<void>;
  notice(text: string, tone?: 'ok' | 'error'): void;
  confirm: ReturnType<typeof useConfirm>['ask'];
}) {
  const router = useRouter();
  const { session } = useSession();
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<'empty' | 'mismatch' | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (password: string, done: string) => {
    setBusy(true);
    try {
      await accountsApi.setPassword(jellyfin, account.Id, password);
      setPw('');
      setAgain('');
      await onDone();
      notice(done);
    } catch (e) {
      notice(adminErrorMessage(e, true), 'error');
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const problem = !pw ? 'empty' : pw !== again ? 'mismatch' : null;
    setError(problem);
    if (!problem) void run(pw, t('settings.accounts.editor.password.saved'));
  };
  const lock = async () => {
    const ok = await confirm({
      title: t('settings.accounts.editor.password.lockTitle'), message: t('settings.accounts.editor.password.lockMessage', { name: account.Name ?? '' }),
      confirmLabel: t('settings.accounts.editor.password.lockConfirm'),
    });
    if (ok) await run(randomPassword(), t('settings.accounts.editor.password.locked'));
  };

  // Jellyfin asks an administrator for the current password of their own account: "Réglages" has the field.
  if (!brickSignIn() && session && guid(session.user.id) === guid(account.Id)) {
    return (
      <SettingsCard intro={t('settings.accounts.editor.password.own')}>
        <View style={{ alignSelf: 'flex-start' }}>
          <SmallButton title={t('settings.accounts.editor.password.ownOpen')} kind="primary" icon="key-outline" onPress={() => router.push(prefsHrefs.password)} />
        </View>
      </SettingsCard>
    );
  }

  return (
    <View style={{ gap: space.lg }}>
      <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20, maxWidth: 720 }}>{t('settings.accounts.editor.password.intro')}</Text>
      <Text role="status" style={{ color: account.HasConfiguredPassword === false ? colors.gold : colors.text, fontSize: font.body }}>
        {t(account.HasConfiguredPassword === false ? 'settings.accounts.editor.password.none' : 'settings.accounts.editor.password.has')}
      </Text>
      <SettingsCard>
        <FieldFrame label={t('settings.accounts.editor.password.new')} error={error === 'empty' ? { error: 'settings.accounts.editor.password.empty' } : null}>
          <Input label={t('settings.accounts.editor.password.new')} value={pw} onChangeText={setPw} secure invalid={error === 'empty'} />
        </FieldFrame>
        <FieldFrame label={t('settings.accounts.editor.password.confirm')} error={error === 'mismatch' ? { error: 'settings.accounts.editor.password.mismatch' } : null}>
          <Input label={t('settings.accounts.editor.password.confirm')} value={again} onChangeText={setAgain} secure invalid={error === 'mismatch'} />
        </FieldFrame>
        <View style={{ alignSelf: 'flex-start' }}>
          <SmallButton title={t('settings.accounts.editor.password.save')} kind="primary" icon="key-outline" busy={busy} onPress={save} />
        </View>
      </SettingsCard>
      {/* For the identity provider only: without one, nobody could sign in any more. */}
      {brickSignIn() ? (
        <SettingsCard heading={t('settings.accounts.editor.password.lock')} intro={t('settings.accounts.editor.password.lockHint')}>
          <View style={{ alignSelf: 'flex-start' }}>
            <SmallButton title={t('settings.accounts.editor.password.lock')} icon="lock-closed-outline" disabled={busy} onPress={() => void lock()} />
          </View>
        </SettingsCard>
      ) : null}
    </View>
  );
}
