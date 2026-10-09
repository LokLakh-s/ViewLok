// A Jellyfin settings page: its blocks of fields (lib/jellyfin/server/form.ts) drawn as the community settings are,
// the save bar under the page, and the save itself: the configuration read again, only the changed fields put
// over it, then sent back whole.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { currentLang, t } from '@/i18n';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import {
  applyChanges, draftOf, planForm, type Choice, type ConfigSource, type Draft, type DraftValue, type FieldGroup, type FieldSpec, type FormOptions, type FormPlan,
} from '@/lib/jellyfin/server/form';
import type { Config } from '@/lib/jellyfin/server/types';
import { useAsync } from '@/lib/useAsync';
import { Columns } from '../../Columns';
import { Loading } from '../../kit';
import { colors, font, space } from '../../theme';
import { Checkbox, SelectMenu, SmallButton } from '../controls';
import { AdminPage, LoadError } from '../Shell';
import { SaveBar, SettingsCard, type BarMessage } from '../settings/Frame';
import { CheckField, FieldFrame, Input } from '../settings/inputs';
import { DirectoryBrowser } from './DirectoryBrowser';

const decimalComma = () => currentLang() === 'fr';

export interface ServerFormState {
  config: Config;
  draft: Draft;
  plan: FormPlan;
  set(key: string, value: DraftValue): void;
  discard(): void;
  save(): Promise<boolean>;
  busy: boolean;
  message: BarMessage | null;
}

/** The draft of `groups` over `config`; a save goes through `source`, then starts over from what was saved. */
export function useServerForm(groups: readonly FieldGroup[], loaded: Config, source: ConfigSource, onSaved?: (config: Config) => void): ServerFormState {
  const [config, setConfig] = useState(loaded);
  useEffect(() => setConfig(loaded), [loaded]);
  const initial = useMemo(() => draftOf(groups, config, decimalComma()), [groups, config]);
  const [draft, setDraft] = useState(initial);
  useEffect(() => setDraft(initial), [initial]);
  const plan = useMemo(() => planForm(groups, config, draft), [groups, config, draft]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<BarMessage | null>(null);
  const set = useCallback((key: string, value: DraftValue) => { setDraft((d) => ({ ...d, [key]: value })); setMessage(null); }, []);
  const discard = useCallback(() => { setDraft(initial); setMessage(null); }, [initial]);
  const save = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    try {
      const latest = await source.load();
      const next = applyChanges(latest, plan.changes);
      await source.save(next);
      setConfig(next);
      onSaved?.(next);
      setMessage({ text: t('settings.save.saved'), tone: 'ok' });
      return true;
    } catch (e) {
      setMessage({ text: adminErrorMessage(e, true), tone: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  }, [source, plan, onSaved]);
  return { config, draft, plan, set, discard, save, busy, message };
}

const choiceText = (c: Choice) => (c.label ? t(c.label) : c.text ?? c.value);

function choicesOf(spec: Extract<FieldSpec, { kind: 'select' | 'flags' }>, options: FormOptions | undefined): readonly Choice[] {
  return spec.choices ?? (spec.options ? options?.[spec.options] ?? [] : []);
}

/** A path: typed, or picked in the server's folders. */
function PathInput({ label, value, files, invalid, onChange }: { label: string; value: string; files?: boolean; invalid?: boolean; onChange(v: string): void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      <View style={{ flexGrow: 1, flexBasis: 260 }}>
        <Input label={label} value={value} onChangeText={onChange} invalid={invalid} mono />
      </View>
      <SmallButton title={t('server.browser.browse')} icon="folder-open-outline" label={`${t('server.browser.browse')} : ${label}`} onPress={() => setOpen(true)} />
      {open && <DirectoryBrowser title={label} initial={value} files={files} onPick={onChange} onClose={() => setOpen(false)} />}
    </View>
  );
}

function Field({ spec, form, options }: { spec: FieldSpec; form: ServerFormState; options?: FormOptions }) {
  const label = t(spec.label);
  const hint = spec.hint ? t(spec.hint) : undefined;
  const value = form.draft[spec.key];
  const error = form.plan.errors[spec.key] ? { error: 'server.form.invalid' as const } : null;
  const set = (v: DraftValue) => form.set(spec.key, v);
  switch (spec.kind) {
    case 'check':
      return <CheckField label={label} hint={hint} checked={value === true} onChange={set} />;
    case 'int':
    case 'number':
      return (
        <FieldFrame label={label} hint={hint} error={error}>
          <Input label={label} value={String(value ?? '')} onChangeText={set} invalid={!!error} numeric width={160} />
        </FieldFrame>
      );
    case 'select': {
      const current = String(value ?? '');
      const list = choicesOf(spec, options).map((c) => ({ value: c.value, label: choiceText(c) }));
      // A value outside the list (an older or hand-edited configuration) stays selectable.
      if (current && !list.some((o) => o.value === current)) list.push({ value: current, label: t('settings.choices.current', { value: current }) });
      const choiceHint = spec.choiceHints?.[current];
      return (
        <FieldFrame label={label} hint={choiceHint ? t(choiceHint) : hint}>
          <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
            <SelectMenu label={label} value={current} options={list} onChange={set} placeholder={t('settings.choices.choose')} minWidth={260} />
          </View>
        </FieldFrame>
      );
    }
    case 'flags': {
      const on = (value as string[] | undefined) ?? [];
      return (
        <FieldFrame label={label} hint={hint}>
          <View role="group" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
            {choicesOf(spec, options).filter((c) => !spec.shown || spec.shown(c.value, form.draft)).map((c) => (
              <Checkbox key={c.value} label={choiceText(c)} checked={on.includes(c.value)}
                onChange={(v) => set(v ? [...on.filter((x) => x !== c.value), c.value] : on.filter((x) => x !== c.value))} />
            ))}
          </View>
        </FieldFrame>
      );
    }
    case 'list':
      return (
        <FieldFrame label={label} hint={hint}>
          <Input label={label} value={String(value ?? '')} onChangeText={set} placeholder={spec.placeholder} multiline={spec.separator === 'line'} mono />
        </FieldFrame>
      );
    case 'path':
      return (
        <FieldFrame label={label} hint={hint}>
          <PathInput label={label} value={String(value ?? '')} files={spec.files} onChange={set} />
        </FieldFrame>
      );
    case 'readonly':
      return (
        <FieldFrame label={label} hint={hint}>
          <Text selectable style={{ color: colors.text, fontSize: font.body, fontFamily: 'monospace' }}>{String(value ?? '') || '-'}</Text>
        </FieldFrame>
      );
    case 'secret':
      return (
        <FieldFrame label={label} hint={hint}>
          <Input label={label} value={String(value ?? '')} onChangeText={set} secure />
        </FieldFrame>
      );
    default:
      return (
        <FieldFrame label={label} hint={hint}>
          <Input label={label} value={String(value ?? '')} onChangeText={set} placeholder={spec.placeholder} multiline={spec.multiline} mono={spec.mono} />
        </FieldFrame>
      );
  }
}

/**
 * The form's blocks, in order; `after` adds a page's own controls under a block. `columns`: side by side as the room
 * allows (a member's settings page on a wide screen, 21/10/2026).
 */
export function ServerFields({ groups, form, options, after, columns = false }: {
  groups: readonly FieldGroup[]; form: ServerFormState; options?: FormOptions; after?(groupId: string): ReactNode; columns?: boolean;
}) {
  const Frame = columns ? TwoColumns : Stack;
  return (
    <Frame>
      {groups.filter((g) => !g.when || g.when(form.draft)).map((g) => (
        <SettingsCard key={g.id} heading={g.heading ? t(g.heading) : undefined} intro={g.intro ? t(g.intro) : undefined}
          label={g.heading ? t(g.heading) : t(g.fields[0]!.label)}>
          {g.fields.filter((f) => !f.when || f.when(form.draft)).map((spec) => <Field key={spec.key} spec={spec} form={form} options={options} />)}
          {after?.(g.id)}
        </SettingsCard>
      ))}
    </Frame>
  );
}

const Stack = ({ children }: { children: ReactNode }) => <View style={{ gap: space.lg }}>{children}</View>;
const TwoColumns = ({ children }: { children: ReactNode }) => <Columns min={420} max={2} gap={space.lg}>{children}</Columns>;

/** The save bar of a form. */
export function FormBar({ form }: { form: ServerFormState }) {
  const invalid = Object.keys(form.plan.errors).length > 0;
  return <SaveBar changes={form.plan.count} invalid={invalid} busy={form.busy} message={form.message} onSave={() => void form.save()} onDiscard={form.discard} />;
}

/** The page around a form: the administration's by default; a member's settings page brings its own. */
export type FormFrame = (p: { title: string; subtitle?: string; footer?: ReactNode; children: ReactNode }) => ReactNode;

/**
 * A whole settings page: loads the configuration (and the server's lists for its choices), then the form and its
 * save bar. `top` and `after` add a page's own parts (a splash screen, a button under a block).
 */
export function ServerFormScreen({ title, subtitle, groups, source, loadOptions, top, after, columns, frame: Frame = AdminPage }: {
  title: string;
  subtitle?: string;
  groups: readonly FieldGroup[];
  source: ConfigSource;
  loadOptions?(signal: AbortSignal): Promise<FormOptions>;
  top?: ReactNode;
  after?(groupId: string): ReactNode;
  /** The blocks side by side as the room allows. */
  columns?: boolean;
  frame?: FormFrame;
}) {
  const loaded = useAsync(async (signal) => {
    const [config, options] = await Promise.all([source.load(signal), loadOptions ? loadOptions(signal) : Promise.resolve(undefined)]);
    return { config, options };
  }, [source]);
  if (!loaded.data) {
    return (
      <Frame title={title} subtitle={subtitle}>
        {loaded.error ? <LoadError error={loaded.error} onRetry={loaded.reload} /> : <Loading />}
      </Frame>
    );
  }
  return <LoadedForm title={title} subtitle={subtitle} groups={groups} source={source} config={loaded.data.config} options={loaded.data.options} top={top} after={after}
    columns={columns} frame={Frame} />;
}

function LoadedForm({ title, subtitle, groups, source, config, options, top, after, columns, frame: Frame }: {
  title: string;
  subtitle?: string;
  groups: readonly FieldGroup[];
  source: ConfigSource;
  config: Config;
  options?: FormOptions;
  top?: ReactNode;
  after?(groupId: string): ReactNode;
  columns?: boolean;
  frame: FormFrame;
}) {
  const form = useServerForm(groups, config, source);
  return (
    <Frame title={title} subtitle={subtitle} footer={<FormBar form={form} />}>
      {top}
      <ServerFields groups={groups} form={form} options={options} after={after} columns={columns} />
    </Frame>
  );
}

/** A line under a block: what an action did. */
export function Note({ text, error = false }: { text: string; error?: boolean }) {
  return <Text role={error ? 'alert' : 'status'} style={{ color: error ? colors.danger : colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{text}</Text>;
}
