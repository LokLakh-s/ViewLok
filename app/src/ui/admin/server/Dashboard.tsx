// The server's dashboard (jellyfin-web 12.1: src/apps/dashboard/routes/index.tsx): the server and its actions
// (scan every library, restart, shut down), how many titles, the running tasks, the sessions, the members' recent
// activity, the server's alerts of the week, and its folders with their disks. Followed live: sessions and tasks
// asked again every few seconds. ViewLok's own (20/10/2026, the audit of the panel): the members over their quota, at
// the top when there are some, and ViewLok's tasks (the requests waiting for a release, the deletions, the series'
// genres, the TV channels: their last and next pass, « Lancer »), with ViewLok's server.

import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { num, t, type Key } from '@/i18n';
import { APP_VERSION } from '@/lib/config';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { formatBytes, isOverQuota } from '@/lib/jellycrowd/admin/quotas';
import type { ViewLokTaskDto, UserQuotaInfoDto } from '@/lib/jellycrowd/admin/types';
import { JellyfinError } from '@/lib/jellyfin/client';
import { SERVER_PAGES } from '@/lib/adminMenu';
import { jellyfin } from '@/lib/jellyfin';
import { serverApi } from '@/lib/jellyfin/server/api';
import { activeSessions, relativeTime, runningTasks, storagePercent, storageTone, storageTotal } from '@/lib/jellyfin/server/dashboard';
import type { FolderStorage, ItemCounts, SystemStorage } from '@/lib/jellyfin/server/types';
import { useAsync } from '@/lib/useAsync';
import type { Href } from 'expo-router';
import { LinkBox } from '../../LinkBox';
import { Columns } from '../../Columns';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { SmallButton } from '../controls';
import { AdminPage, Empty, LoadError, useMembers } from '../Shell';
import { usePoll } from './usePoll';
import { ActivityRow, SessionCard, Widget } from './Widgets';
import { Note } from './ServerForm';

type Power = { state: 'idle' } | { state: 'restarting' } | { state: 'restarted' } | { state: 'stopped' } | { state: 'error'; text: string };

/** After a restart: asked again every 2 s until the server answers (2 min at most). */
async function waitForServer(): Promise<boolean> {
  await new Promise((r) => setTimeout(r, 3000));
  for (let i = 0; i < 60; i++) {
    try {
      await serverApi.ping(jellyfin);
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  return false;
}

function ServerBlock({ onRestarted }: { onRestarted(): void }) {
  const info = useAsync((signal) => serverApi.info(jellyfin, signal), []);
  const { element, ask } = useConfirm();
  const [power, setPower] = useState<Power>({ state: 'idle' });
  const [scan, setScan] = useState<{ busy: boolean; note: string | null; error: boolean }>({ busy: false, note: null, error: false });
  const restart = async () => {
    if (!(await ask({ title: t('server.dashboard.restart'), message: t('server.dashboard.restartConfirm'), confirmLabel: t('server.dashboard.restart'), danger: true }))) return;
    try {
      await serverApi.restart(jellyfin);
      setPower({ state: 'restarting' });
      const back = await waitForServer();
      setPower(back ? { state: 'restarted' } : { state: 'error', text: t('server.dashboard.restartLate') });
      if (back) { info.reload(); onRestarted(); }
    } catch (e) {
      setPower({ state: 'error', text: adminErrorMessage(e, true) });
    }
  };
  const shutdown = async () => {
    if (!(await ask({ title: t('server.dashboard.shutdown'), message: t('server.dashboard.shutdownConfirm'), confirmLabel: t('server.dashboard.shutdown'), danger: true }))) return;
    try {
      await serverApi.shutdown(jellyfin);
      setPower({ state: 'stopped' });
    } catch (e) {
      setPower({ state: 'error', text: adminErrorMessage(e, true) });
    }
  };
  const scanAll = async () => {
    setScan({ busy: true, note: null, error: false });
    try {
      await serverApi.scanAll(jellyfin);
      setScan({ busy: false, note: t('server.dashboard.scanStarted'), error: false });
    } catch (e) {
      setScan({ busy: false, note: adminErrorMessage(e, true), error: true });
    }
  };
  const s = info.data;
  const rows: [Key, string | null | undefined][] = [
    ['server.dashboard.name', s?.ServerName],
    ['server.dashboard.version', s?.Version],
    ['server.dashboard.appVersion', APP_VERSION],
  ];
  return (
    <Widget title={t('server.dashboard.server')}>
      {info.error ? <LoadError error={info.error} onRetry={info.reload} /> : (
        <View role="list" style={{ gap: space.xs }}>
          {rows.map(([label, value]) => (
            <View key={label} role="listitem" style={{ flexDirection: 'row', gap: space.md }}>
              <Text style={{ width: 150, color: colors.textDim, fontSize: font.small + 1 }}>{t(label)}</Text>
              <Text style={{ flex: 1, color: colors.text, fontSize: font.small + 1, fontWeight: '600' }}>{value || '-'}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <SmallButton title={t('server.dashboard.scanAll')} icon="refresh" busy={scan.busy} onPress={() => void scanAll()} />
        <SmallButton title={t('server.dashboard.restart')} icon="reload" kind="danger" busy={power.state === 'restarting'} onPress={() => void restart()} />
        <SmallButton title={t('server.dashboard.shutdown')} icon="power" kind="danger" onPress={() => void shutdown()} />
      </View>
      {scan.note ? <Note text={scan.note} error={scan.error} /> : null}
      {power.state === 'restarting' ? <Note text={t('server.dashboard.restarting')} /> : null}
      {power.state === 'restarted' ? <Note text={t('server.dashboard.restarted')} /> : null}
      {power.state === 'stopped' ? <Note text={t('server.dashboard.stopped')} error /> : null}
      {power.state === 'error' ? <Note text={power.text} error /> : null}
      {element}
    </Widget>
  );
}

const COUNTS: [keyof ItemCounts, Key][] = [
  ['MovieCount', 'server.counts.movies'],
  ['SeriesCount', 'server.counts.series'],
  ['EpisodeCount', 'server.counts.episodes'],
  ['AlbumCount', 'server.counts.albums'],
  ['SongCount', 'server.counts.songs'],
  ['MusicVideoCount', 'server.counts.musicVideos'],
  ['BookCount', 'server.counts.books'],
  ['BoxSetCount', 'server.counts.collections'],
];

function CountsBlock() {
  const counts = useAsync((signal) => serverApi.counts(jellyfin, signal), []);
  return (
    <Widget title={t('server.counts.title')}>
      {counts.error ? <LoadError error={counts.error} onRetry={counts.reload} /> : (
        <View role="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {COUNTS.map(([key, label]) => (
            <View key={key} role="listitem" style={{ minWidth: 104, flexGrow: 1, padding: space.sm, borderRadius: radius.sm, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ color: colors.text, fontSize: font.title - 4, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{counts.data ? num(counts.data[key] ?? 0) : '…'}</Text>
              <Text style={{ color: colors.textDim, fontSize: font.small }}>{t(label)}</Text>
            </View>
          ))}
        </View>
      )}
    </Widget>
  );
}

function TasksBlock({ tick }: { tick: number }) {
  const tasks = usePoll((signal) => serverApi.tasks(jellyfin, signal), (d) => (d && runningTasks(d).length ? 2000 : 10_000));
  const running = runningTasks(tasks.data ?? []);
  void tick;
  if (!running.length) return null;
  return (
    <Widget title={t('server.dashboard.runningTasks')} href={SERVER_PAGES.tasks as Href}>
      <View role="list" style={{ gap: space.sm }}>
        {running.map((task) => (
          <View key={task.Id} role="listitem" style={{ gap: 4 }}>
            <Text style={{ color: colors.text, fontSize: font.small + 1 }}>{task.Name}</Text>
            <View role="progressbar" aria-valuenow={Math.round(task.CurrentProgressPercentage ?? 0)} aria-valuemin={0} aria-valuemax={100} aria-label={task.Name ?? ''}
              style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(2, task.CurrentProgressPercentage ?? 0)}%`, height: 6, backgroundColor: colors.accent }} />
            </View>
            <Text style={{ color: colors.textDim, fontSize: font.small - 1 }}>{task.State === 'Cancelling' ? t('server.tasks.stopping') : `${Math.round(task.CurrentProgressPercentage ?? 0)} %`}</Text>
          </View>
        ))}
      </View>
    </Widget>
  );
}

/** The members over their quota (Quota/All), at the top while there are some; Utilisateurs lists only them. */
function OverQuotaAlert() {
  const quotas = useAsync((signal) => adminApi.quotas(jellyfin, signal).catch(() => [] as UserQuotaInfoDto[]), []);
  const { nameOf } = useMembers();
  const over = (quotas.data ?? []).filter(isOverQuota);
  if (!over.length) return null;
  const names = over.map((q) => nameOf(q.UserId)).join(', ');
  return (
    <View role="alert" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md,
      borderWidth: 1, borderColor: `${colors.danger}88`, backgroundColor: `${colors.danger}14` }}>
      <Ionicons name="alert-circle" size={20} color={colors.danger} />
      <Text style={{ flex: 1, minWidth: 200, color: colors.text, fontSize: font.body }}>{t('server.dashboard.overQuota', { count: over.length, names })}</Text>
      <LinkBox href={'/admin/users?over=1' as Href} label={t('server.dashboard.overQuotaSee')} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Text style={{ color: colors.danger, fontSize: font.small + 1, fontWeight: '700' }}>{t('server.dashboard.overQuotaSee')}</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.danger} />
      </LinkBox>
    </View>
  );
}

/** One of ViewLok's tasks: what it does, its last and next pass, why its last one failed; « Lancer ». */
function ViewLokTaskRow({ task, now, busy, onRun }: { task: ViewLokTaskDto; now: number; busy: boolean; onRun(): void }) {
  const name = t(`server.dashboard.lokviewTask.${task.Id}.name`);
  const when = task.Running
    ? t('server.dashboard.lokviewRunning')
    : [task.LastRunAt ? t('server.dashboard.lokviewLast', { when: relativeTime(task.LastRunAt, now) }) : t('server.dashboard.lokviewNever'),
      task.NextRunAt ? t('server.dashboard.lokviewNext', { when: relativeTime(task.NextRunAt, now) }) : t('server.dashboard.lokviewNoNext')].join(' · ');
  return (
    <View role="listitem" aria-label={name} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '600' }}>{name}</Text>
        <Text style={{ color: colors.textDim, fontSize: font.small - 1 }}>{t(`server.dashboard.lokviewTask.${task.Id}.hint`)}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {task.Running ? <ActivityIndicator size="small" color={colors.accent} /> : null}
          <Text style={{ color: task.Running ? colors.accent : colors.textDim, fontSize: font.small }}>{when}</Text>
        </View>
        {task.LastError && !task.Running ? <Text style={{ color: colors.danger, fontSize: font.small }}>{t('server.dashboard.lokviewFailed', { error: task.LastError })}</Text> : null}
      </View>
      <SmallButton title={t('server.dashboard.lokviewRun')} icon="play" label={t('server.dashboard.lokviewRunOf', { name })} disabled={task.Running || busy} busy={busy}
        onPress={onRun} />
    </View>
  );
}

/** ViewLok's tasks (its server's GET Maintenance/Tasks): asked again every 3 s while one runs, else every 30 s. */
function ViewLokTasksBlock() {
  const tasks = usePoll((signal) => adminApi.lokviewTasks(jellyfin, signal), (d) => (d?.some((x) => x.Running) ? 3000 : 30_000));
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const now = Date.now();
  const run = async (task: ViewLokTaskDto) => {
    setBusy(task.Id);
    setNote(null);
    try {
      await adminApi.runLokviewTask(jellyfin, task.Id);
      setNote({ text: t('server.dashboard.lokviewStarted', { name: t(`server.dashboard.lokviewTask.${task.Id}.name`) }), error: false });
    } catch (e) {
      setNote({ text: e instanceof JellyfinError && e.status === 409 ? t('server.dashboard.lokviewRefused') : adminErrorMessage(e, true), error: true });
    }
    setBusy(null);
    tasks.reload();
  };
  return (
    <Widget title={t('server.dashboard.lokviewTasks')}>
      {tasks.error && !tasks.data ? <LoadError error={tasks.error} onRetry={tasks.reload} />
        : !tasks.data ? <Text style={{ color: colors.textDim }}>{t('common.loading')}</Text>
        : (
          <View role="list" style={{ gap: space.md }}>
            {tasks.data.map((task) => <ViewLokTaskRow key={task.Id} task={task} now={now} busy={busy === task.Id} onRun={() => void run(task)} />)}
          </View>
        )}
      {note ? <Note text={note.text} error={note.error} /> : null}
    </Widget>
  );
}

function SessionsBlock() {
  const sessions = usePoll((signal) => serverApi.sessions(jellyfin, signal), () => 5000);
  const now = Date.now();
  const list = activeSessions(sessions.data ?? [], now);
  return (
    <Widget title={t('server.dashboard.sessions')} href={SERVER_PAGES.devices as Href}>
      {sessions.error && !sessions.data ? <LoadError error={sessions.error} onRetry={sessions.reload} />
        : !sessions.data ? <Text style={{ color: colors.textDim }}>{t('common.loading')}</Text>
        : list.length === 0 ? <Empty>{t('server.dashboard.noSessions')}</Empty>
        : (
          <Columns min={340} max={2} gap={space.sm}>
            {list.map((s) => <SessionCard key={s.Id} session={s} now={now} onChanged={sessions.reload} />)}
          </Columns>
        )}
    </Widget>
  );
}

const DAY = 86_400_000;

function ActivityBlock({ alerts }: { alerts: boolean }) {
  // Members' activity of the last day (7 entries), the server's alerts of the week (4), as jellyfin-web.
  const [since] = useState(() => new Date(Date.now() - (alerts ? 7 : 1) * DAY).toISOString());
  const entries = usePoll((signal) => serverApi.activity(jellyfin, { limit: alerts ? 4 : 7, minDate: since, hasUserId: !alerts }, signal), () => 30_000);
  const items = entries.data?.Items ?? [];
  if (alerts && !items.length) return null;
  const now = Date.now();
  return (
    <Widget title={t(alerts ? 'server.dashboard.alerts' : 'server.dashboard.activity')} href={SERVER_PAGES.activity as Href}>
      {entries.error && !entries.data ? <LoadError error={entries.error} onRetry={entries.reload} />
        : !entries.data ? <Text style={{ color: colors.textDim }}>{t('common.loading')}</Text>
        : items.length === 0 ? <Empty>{t('server.dashboard.noActivity')}</Empty>
        : <View role="list" style={{ gap: space.md }}>{items.map((e) => <ActivityRow key={e.Id} entry={e} now={now} />)}</View>}
    </Widget>
  );
}

const FOLDERS: [keyof SystemStorage, Key][] = [
  ['CacheFolder', 'server.paths.cache'],
  ['ImageCacheFolder', 'server.paths.imageCache'],
  ['ProgramDataFolder', 'server.paths.programData'],
  ['LogFolder', 'server.paths.logs'],
  ['InternalMetadataFolder', 'server.paths.metadata'],
  ['TranscodingTempFolder', 'server.paths.transcodes'],
  ['WebFolder', 'server.paths.web'],
];

function FolderRow({ label, folder }: { label: string; folder?: FolderStorage }) {
  const total = storageTotal(folder);
  const percent = storagePercent(folder);
  const tone = storageTone(percent);
  const color = tone === 'danger' ? colors.danger : tone === 'warning' ? colors.gold : colors.accent;
  return (
    <View role="listitem" style={{ gap: 4 }}>
      <Text style={{ color: colors.textDim, fontSize: font.small }}>{label}</Text>
      <Text selectable style={{ color: colors.text, fontSize: font.small + 1, fontFamily: 'monospace' }}>{folder?.Path ?? '…'}</Text>
      {folder ? (
        <>
          <View role="progressbar" aria-label={label} aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100}
            style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
            <View style={{ width: `${percent}%`, height: 6, backgroundColor: color }} />
          </View>
          <Text style={{ color: colors.textDim, fontSize: font.small - 1 }}>
            {total < 0 ? t('server.paths.unknown') : t('server.paths.space', { used: formatBytes(folder.UsedSpace ?? 0), total: formatBytes(total), percent: Math.round(percent) })}
            {folder.StorageType ? ` · ${folder.StorageType}` : ''}
          </Text>
        </>
      ) : null}
    </View>
  );
}

function PathsBlock() {
  const storage = useAsync((signal) => serverApi.storage(jellyfin, signal), []);
  return (
    <Widget title={t('server.paths.title')}>
      {storage.error ? <LoadError error={storage.error} onRetry={storage.reload} /> : (
        <View role="list" style={{ gap: space.md }}>
          {FOLDERS.map(([key, label]) => <FolderRow key={key} label={t(label)} folder={storage.data?.[key] as FolderStorage | undefined} />)}
        </View>
      )}
    </Widget>
  );
}

export function DashboardScreen() {
  const [tick, setTick] = useState(0);
  return (
    <AdminPage title={t('admin.sections.server')}>
      <OverQuotaAlert />
      <Columns min={420} max={2} gap={space.lg}>
        <View style={{ gap: space.lg }}>
          <ServerBlock onRestarted={() => setTick((n) => n + 1)} />
          <CountsBlock key={`c${tick}`} />
          <TasksBlock tick={tick} />
          <ViewLokTasksBlock />
          <SessionsBlock key={`s${tick}`} />
        </View>
        <View style={{ gap: space.lg }}>
          <ActivityBlock alerts />
          <ActivityBlock alerts={false} />
          <PathsBlock key={`p${tick}`} />
        </View>
      </Columns>
    </AdminPage>
  );
}
