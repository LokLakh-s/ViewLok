// Avancé → Clés d'API, Journaux du serveur and Tâches planifiées, as jellyfin-web 12.1 (src/apps/dashboard/routes/
// keys, logs, tasks). A log file is read as text, copied, downloaded, or followed as it grows; a task is started,
// stopped, and its triggers added or removed (the whole list is sent back).

import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { SERVER_PAGES } from '@/lib/adminMenu';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { formatBytes } from '@/lib/jellycrowd/admin/quotas';
import { jellyfin } from '@/lib/jellyfin';
import { serverApi, type ApiKey } from '@/lib/jellyfin/server/api';
import { dateTime, durationText, relativeTime } from '@/lib/jellyfin/server/dashboard';
import type { FieldGroup } from '@/lib/jellyfin/server/form';
import { systemSource } from '@/lib/jellyfin/server/sources';
import {
  byCategory, dayName, INTERVALS, intervalText, newTrigger, timeLimitText, TIMES_OF_DAY, timeOfDay, TRIGGER_TYPES, triggerText, WEEK,
} from '@/lib/jellyfin/server/tasks';
import type { DayOfWeek, TaskInfo, TaskTriggerType } from '@/lib/jellyfin/server/types';
import { useAsync } from '@/lib/useAsync';
import { Modal } from '../../jellycrowd/member/Modal';
import { LinkBox } from '../../LinkBox';
import { Loading } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { SelectMenu, SmallButton } from '../controls';
import { AdminPage, Empty, LoadError } from '../Shell';
import { FieldFrame, Input } from '../settings/inputs';
import { CellText, DataTable, type Column } from './DataTable';
import { FormBar, Note, ServerFields, useServerForm } from './ServerForm';
import { usePoll } from './usePoll';
import { Widget } from './Widgets';

/** Text to the clipboard (web): true once copied. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A text as a downloaded file (web). */
function download(name: string, text: string): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Clés d'API

function NewKeyDialog({ onClose, onCreated }: { onClose(): void; onCreated(): void }) {
  const [app, setApp] = useState('');
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const create = async () => {
    setState({ busy: true, error: null });
    try {
      await serverApi.createKey(jellyfin, app.trim());
      onCreated();
      onClose();
    } catch (e) {
      setState({ busy: false, error: adminErrorMessage(e, true) });
    }
  };
  return (
    <Modal title={t('server.keys.new')} onClose={onClose} closeLabel={t('admin.common.close')}>
      <FieldFrame label={t('server.keys.appName')} hint={t('server.keys.appNameHint')}>
        <Input label={t('server.keys.appName')} value={app} onChangeText={setApp} autoFocus />
      </FieldFrame>
      {state.error ? <Note text={state.error} error /> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.keys.create')} kind="primary" icon="add" busy={state.busy} disabled={!app.trim()} onPress={() => void create()} />
      </View>
    </Modal>
  );
}

export function KeysScreen() {
  const keys = useAsync((signal) => serverApi.keys(jellyfin, signal), []);
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const { element, ask } = useConfirm();
  const revoke = async (k: ApiKey) => {
    if (!(await ask({ title: t('server.keys.revoke'), message: t('server.keys.revokeConfirm', { app: k.AppName ?? '' }), confirmLabel: t('server.keys.revoke'), danger: true }))) return;
    try {
      await serverApi.revokeKey(jellyfin, k.AccessToken);
      setNote({ text: t('server.keys.revoked', { app: k.AppName ?? '' }), error: false });
      keys.reload();
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    }
  };
  const copy = async (k: ApiKey) => setNote(await copyText(k.AccessToken)
    ? { text: t('server.keys.copied', { app: k.AppName ?? '' }), error: false } : { text: t('server.keys.copyFailed'), error: true });
  const columns: Column<ApiKey>[] = [
    { id: 'key', header: t('server.keys.key'), width: 300, grow: true, render: (k) => <CellText mono>{k.AccessToken}</CellText> },
    { id: 'app', header: t('server.keys.app'), width: 180, sort: (k) => k.AppName ?? '', render: (k) => <CellText>{k.AppName}</CellText> },
    { id: 'date', header: t('server.keys.issued'), width: 170, sort: (k) => Date.parse(k.DateCreated ?? '') || 0, render: (k) => <CellText dim>{dateTime(k.DateCreated)}</CellText> },
    { id: 'actions', header: t('server.table.actions'), headerHidden: true, width: 100, center: true,
      render: (k) => (
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          {Platform.OS === 'web' ? <SmallButton title="" icon="copy-outline" label={t('server.keys.copyOf', { app: k.AppName ?? '' })} onPress={() => void copy(k)} /> : null}
          <SmallButton title="" icon="trash-outline" kind="danger" label={t('server.keys.revokeOf', { app: k.AppName ?? '' })} onPress={() => void revoke(k)} />
        </View>
      ) },
  ];
  return (
    <AdminPage title={t('admin.sections.keys')} subtitle={t('server.keys.subtitle')}
      actions={<SmallButton title={t('server.keys.new')} icon="add" kind="primary" onPress={() => setCreating(true)} />}>
      {note ? <Note text={note.text} error={note.error} /> : null}
      {keys.error ? <LoadError error={keys.error} onRetry={keys.reload} />
        : !keys.data ? <Loading />
        : <DataTable label={t('admin.sections.keys')} columns={columns} rows={keys.data} rowKey={(k) => k.AccessToken} rowLabel={(k) => k.AppName ?? ''}
            initialSort={{ id: 'date', desc: true }} empty={t('server.keys.none')} />}
      {creating && <NewKeyDialog onClose={() => setCreating(false)} onCreated={keys.reload} />}
      {element}
    </AdminPage>
  );
}

// ---- Journaux du serveur

const SLOW: FieldGroup[] = [
  {
    id: 'slow',
    fields: [
      { key: 'EnableSlowResponseWarning', kind: 'check', label: 'server.logs.slowEnable' },
      { key: 'SlowResponseThresholdMs', kind: 'int', min: 0, label: 'server.logs.slowTime', hint: 'server.logs.slowTimeHint', when: (d) => d.EnableSlowResponseWarning === true },
    ],
  },
];

const logHref = (name: string) => `${SERVER_PAGES.serverLogs}/${encodeURIComponent(name)}` as Href;

function LogsList() {
  const logs = useAsync((signal) => serverApi.logs(jellyfin, signal), []);
  const list = useMemo(() => [...(logs.data ?? [])].sort((a, b) => (Date.parse(b.DateModified ?? '') || 0) - (Date.parse(a.DateModified ?? '') || 0)), [logs.data]);
  const now = Date.now();
  if (logs.error) return <LoadError error={logs.error} onRetry={logs.reload} />;
  if (!logs.data) return <Loading />;
  if (!list.length) return <Empty>{t('server.logs.none')}</Empty>;
  return (
    <View role="list" aria-label={t('server.logs.files')} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' }}>
      {list.map((f, i) => (
        <LinkBox key={f.Name} href={logHref(f.Name)} label={f.Name}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}
          hoverStyle={{ backgroundColor: colors.surfaceHigh }}>
          <Ionicons name="document-text-outline" size={20} color={colors.textDim} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: font.body, fontFamily: 'monospace' }}>{f.Name}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.small }}>
              {[dateTime(f.DateModified), relativeTime(f.DateModified, now), f.Size !== undefined ? formatBytes(f.Size) : null].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
        </LinkBox>
      ))}
    </View>
  );
}

function SlowWarning() {
  const config = useAsync((signal) => systemSource.load(signal), []);
  if (!config.data) return config.error ? <LoadError error={config.error} onRetry={config.reload} /> : null;
  return <SlowForm config={config.data} />;
}

function SlowForm({ config }: { config: Record<string, unknown> }) {
  const form = useServerForm(SLOW, config, systemSource);
  return (
    <View style={{ gap: space.sm }}>
      <ServerFields groups={SLOW} form={form} />
      {form.plan.count > 0 || form.message ? <FormBar form={form} /> : null}
    </View>
  );
}

export function ServerLogsScreen() {
  return (
    <AdminPage title={t('admin.sections.serverLogs')}>
      <SlowWarning />
      <LogsList />
    </AdminPage>
  );
}

export function LogFileScreen() {
  const { file } = useLocalSearchParams<{ file: string }>();
  const name = String(file ?? '');
  const [watch, setWatch] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const log = usePoll((signal) => serverApi.log(jellyfin, name, signal), () => (watch ? 2000 : 3_600_000));
  const scroller = useRef<ScrollView>(null);
  // Followed: kept at its end as it grows.
  useEffect(() => { if (watch) scroller.current?.scrollToEnd({ animated: false }); }, [watch, log.data]);
  const copy = async () => setNote(await copyText(log.data ?? '') ? { text: t('server.logs.copied'), error: false } : { text: t('server.keys.copyFailed'), error: true });
  return (
    <AdminPage title={name}
      actions={(
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <SmallButton title={t(watch ? 'server.logs.unwatch' : 'server.logs.watch')} icon={watch ? 'pause' : 'eye-outline'} kind={watch ? 'primary' : 'secondary'} onPress={() => setWatch((w) => !w)} />
          {Platform.OS === 'web' ? <SmallButton title={t('server.logs.copy')} icon="copy-outline" disabled={!log.data} onPress={() => void copy()} /> : null}
          {Platform.OS === 'web' ? <SmallButton title={t('server.logs.download')} icon="download-outline" disabled={!log.data} onPress={() => download(name, log.data ?? '')} /> : null}
        </View>
      )}>
      <LinkBox href={SERVER_PAGES.serverLogs as Href} dismissTo label={t('admin.sections.serverLogs')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
        <Ionicons name="chevron-back" size={14} color={colors.accent} />
        <Text style={{ color: colors.accent, fontSize: font.small + 1, fontWeight: '600' }}>{t('admin.sections.serverLogs')}</Text>
      </LinkBox>
      {note ? <Note text={note.text} error={note.error} /> : null}
      {log.error && log.data === undefined ? (
        <View style={{ gap: space.sm }}>
          <Note text={t('server.logs.loadFailed')} error />
          <View style={{ alignItems: 'flex-start' }}><SmallButton title={t('server.logs.retry')} icon="refresh" onPress={log.reload} /></View>
        </View>
      ) : log.data === undefined ? <Loading /> : (
        <ScrollView ref={scroller} nestedScrollEnabled style={{ maxHeight: 640, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.bg }}
          contentContainerStyle={{ padding: space.md }}>
          <ScrollView horizontal>
            <Text selectable style={{ color: colors.text, fontFamily: 'monospace', fontSize: font.small, lineHeight: 18 }}>{log.data}</Text>
          </ScrollView>
        </ScrollView>
      )}
    </AdminPage>
  );
}

// ---- Tâches planifiées

const taskHref = (id: string) => `${SERVER_PAGES.tasks}/${encodeURIComponent(id)}` as Href;

/** "Dernière exécution il y a 2 h, en 3 min 12 s (échec)". */
function lastRun(task: TaskInfo, now: number): { text: string; tone: 'dim' | 'danger' } | null {
  if (task.State === 'Cancelling') return { text: t('server.tasks.stopping'), tone: 'dim' };
  const r = task.LastExecutionResult;
  if (!r?.StartTimeUtc || !r.EndTimeUtc) return null;
  const took = durationText(Date.parse(r.EndTimeUtc) - Date.parse(r.StartTimeUtc));
  const base = t('server.tasks.lastRan', { when: relativeTime(r.EndTimeUtc, now), took });
  if (r.Status === 'Failed') return { text: `${base} (${t('server.tasks.failed')})`, tone: 'danger' };
  if (r.Status === 'Cancelled') return { text: `${base} (${t('server.tasks.cancelled')})`, tone: 'dim' };
  if (r.Status === 'Aborted') return { text: `${base} (${t('server.tasks.aborted')})`, tone: 'danger' };
  return { text: base, tone: 'dim' };
}

function TaskRow({ task, now, onChanged }: { task: TaskInfo; now: number; onChanged(): void }) {
  const [error, setError] = useState<string | null>(null);
  const running = task.State === 'Running' || task.State === 'Cancelling';
  const act = async () => {
    setError(null);
    try {
      if (running) await serverApi.stopTask(jellyfin, task.Id);
      else await serverApi.startTask(jellyfin, task.Id);
      onChanged();
    } catch (e) {
      setError(adminErrorMessage(e, true));
    }
  };
  const last = lastRun(task, now);
  return (
    <View role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <View style={{ flex: 1, gap: 2 }}>
        <LinkBox href={taskHref(task.Id)} label={task.Name ?? ''}>
          {({ hovered }) => <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600', textDecorationLine: hovered ? 'underline' : 'none' }}>{task.Name}</Text>}
        </LinkBox>
        {task.State === 'Running' ? (
          <View role="progressbar" aria-label={task.Name ?? ''} aria-valuenow={Math.round(task.CurrentProgressPercentage ?? 0)} aria-valuemin={0} aria-valuemax={100}
            style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden', maxWidth: 420 }}>
            <View style={{ width: `${Math.max(2, task.CurrentProgressPercentage ?? 0)}%`, height: 6, backgroundColor: colors.accent }} />
          </View>
        ) : last ? <Text style={{ color: last.tone === 'danger' ? colors.danger : colors.textDim, fontSize: font.small }}>{last.text}</Text> : null}
        {error ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small }}>{error}</Text> : null}
      </View>
      <SmallButton title="" icon={running ? 'stop' : 'play'} disabled={task.State === 'Cancelling'}
        label={t(running ? 'server.tasks.stopOf' : 'server.tasks.startOf', { name: task.Name ?? '' })} onPress={() => void act()} />
    </View>
  );
}

export function TasksScreen() {
  const tasks = usePoll((signal) => serverApi.tasks(jellyfin, signal), (d) => (d?.some((x) => x.State !== 'Idle') ? 2000 : 15_000));
  const now = Date.now();
  return (
    <AdminPage title={t('admin.sections.tasks')}>
      {tasks.error && !tasks.data ? <LoadError error={tasks.error} onRetry={tasks.reload} />
        : !tasks.data ? <Loading />
        : byCategory(tasks.data).map(({ category, tasks: list }) => (
          <Widget key={category} title={category || t('server.tasks.other')}>
            <View role="list">{list.map((task) => <TaskRow key={task.Id} task={task} now={now} onChanged={tasks.reload} />)}</View>
          </Widget>
        ))}
    </AdminPage>
  );
}

function NewTriggerDialog({ onClose, onAdd }: { onClose(): void; onAdd(trigger: NonNullable<ReturnType<typeof newTrigger>>): Promise<void> }) {
  const [type, setType] = useState<TaskTriggerType>('DailyTrigger');
  const [time, setTime] = useState(TIMES_OF_DAY[12]!);
  const [day, setDay] = useState<DayOfWeek>('Sunday');
  const [every, setEvery] = useState(INTERVALS[7]!);
  const [hours, setHours] = useState('');
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const trigger = newTrigger(type, time, day, every, hours);
  const add = async () => {
    if (!trigger) return;
    setState({ busy: true, error: null });
    try {
      await onAdd(trigger);
      onClose();
    } catch (e) {
      setState({ busy: false, error: adminErrorMessage(e, true) });
    }
  };
  return (
    <Modal title={t('server.tasks.addTrigger')} onClose={onClose} closeLabel={t('admin.common.close')}>
      <FieldFrame label={t('server.tasks.triggerType')}>
        <SelectMenu label={t('server.tasks.triggerType')} value={type} placeholder={t('settings.choices.choose')} onChange={(v) => setType(v as TaskTriggerType)}
          options={TRIGGER_TYPES.map((x) => ({ value: x, label: t(`server.tasks.types.${x}` as Key) }))} />
      </FieldFrame>
      {type === 'WeeklyTrigger' ? (
        <FieldFrame label={t('server.tasks.day')}>
          <SelectMenu label={t('server.tasks.day')} value={day} placeholder={t('settings.choices.choose')} onChange={(v) => setDay(v as DayOfWeek)}
            options={WEEK.map((d) => ({ value: d, label: dayName(d) }))} />
        </FieldFrame>
      ) : null}
      {type === 'DailyTrigger' || type === 'WeeklyTrigger' ? (
        <FieldFrame label={t('server.tasks.time')}>
          <SelectMenu label={t('server.tasks.time')} value={String(time)} placeholder={t('settings.choices.choose')} onChange={(v) => setTime(Number(v))}
            options={TIMES_OF_DAY.map((x) => ({ value: String(x), label: timeOfDay(x) }))} />
        </FieldFrame>
      ) : null}
      {type === 'IntervalTrigger' ? (
        <FieldFrame label={t('server.tasks.every')}>
          <SelectMenu label={t('server.tasks.every')} value={String(every)} placeholder={t('settings.choices.choose')} onChange={(v) => setEvery(Number(v))}
            options={INTERVALS.map((x) => ({ value: String(x), label: intervalText(x) }))} />
        </FieldFrame>
      ) : null}
      <FieldFrame label={t('server.tasks.limit')} hint={t('server.tasks.limitHint')} error={trigger ? null : { error: 'server.form.invalid' }}>
        <Input label={t('server.tasks.limit')} value={hours} onChangeText={setHours} numeric width={160} invalid={!trigger} />
      </FieldFrame>
      {state.error ? <Note text={state.error} error /> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.tasks.add')} kind="primary" icon="add" busy={state.busy} disabled={!trigger} onPress={() => void add()} />
      </View>
    </Modal>
  );
}

export function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const taskId = String(id ?? '');
  const task = usePoll((signal) => serverApi.task(jellyfin, taskId, signal), (d) => (d && d.State !== 'Idle' ? 2000 : 15_000));
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const { element, ask } = useConfirm();
  const now = Date.now();
  const data = task.data;
  // The list sent replaces the server's: always built on the list read again just before.
  const save = async (triggers: NonNullable<TaskInfo['Triggers']>) => {
    await serverApi.setTriggers(jellyfin, taskId, triggers);
    task.reload();
  };
  const remove = async (index: number) => {
    if (!data) return;
    if (!(await ask({ title: t('server.tasks.removeTrigger'), message: t('server.tasks.removeTriggerConfirm'), confirmLabel: t('server.tasks.remove'), danger: true }))) return;
    try {
      // The same trigger in the list read again (another one may have been added or removed meanwhile).
      const latest = (await serverApi.task(jellyfin, taskId)).Triggers ?? [];
      const target = JSON.stringify((data.Triggers ?? [])[index]);
      const at = latest.findIndex((x) => JSON.stringify(x) === target);
      if (at !== -1) await save(latest.filter((_, i) => i !== at));
      else task.reload();
      setNote({ text: t('server.tasks.triggerRemoved'), error: false });
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    }
  };
  if (!data) {
    return <AdminPage title={t('admin.sections.tasks')}>{task.error ? <LoadError error={task.error} onRetry={task.reload} /> : <Loading />}</AdminPage>;
  }
  const last = lastRun(data, now);
  return (
    <AdminPage title={data.Name ?? ''} subtitle={data.Description ?? undefined}
      actions={<SmallButton title={t('server.tasks.addTrigger')} icon="add" kind="primary" onPress={() => setAdding(true)} />}>
      <LinkBox href={SERVER_PAGES.tasks as Href} dismissTo label={t('admin.sections.tasks')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
        <Ionicons name="chevron-back" size={14} color={colors.accent} />
        <Text style={{ color: colors.accent, fontSize: font.small + 1, fontWeight: '600' }}>{t('admin.sections.tasks')}</Text>
      </LinkBox>
      {last ? <Text style={{ color: last.tone === 'danger' ? colors.danger : colors.textDim }}>{last.text}</Text> : null}
      {data.LastExecutionResult?.ErrorMessage ? <Note text={data.LastExecutionResult.ErrorMessage} error /> : null}
      {note ? <Note text={note.text} error={note.error} /> : null}
      <Widget title={t('server.tasks.triggers')}>
        {(data.Triggers ?? []).length === 0 ? <Empty>{t('server.tasks.noTriggers')}</Empty> : (
          <View role="list" style={{ gap: space.xs }}>
            {(data.Triggers ?? []).map((tr, i) => (
              <View key={`${i}${JSON.stringify(tr)}`} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs }}>
                <Ionicons name="alarm-outline" size={18} color={colors.textDim} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: font.body }}>{triggerText(tr)}</Text>
                  {timeLimitText(tr) ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{timeLimitText(tr)}</Text> : null}
                </View>
                <SmallButton title="" icon="trash-outline" kind="danger" label={t('server.tasks.removeOf', { trigger: triggerText(tr) })} onPress={() => void remove(i)} />
              </View>
            ))}
          </View>
        )}
      </Widget>
      {adding && (
        <NewTriggerDialog onClose={() => setAdding(false)} onAdd={async (trigger) => {
          const latest = await serverApi.task(jellyfin, taskId);
          await save([...(latest.Triggers ?? []), trigger]);
          setNote({ text: t('server.tasks.triggerAdded'), error: false });
        }} />
      )}
      {element}
    </AdminPage>
  );
}
