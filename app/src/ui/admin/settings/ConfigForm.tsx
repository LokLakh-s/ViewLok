// A settings sub-tab's form: its blocks of fields (lib/.../settings/fields.ts), each field
// drawn by kind, the draft kept here, and what a save would send (formOps). The screen
// around it loads the configuration, saves, and adds its own buttons (tests, "Connecter").

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { brandingFileProblem, uploadBrandingImage, type ServarrResources } from '@/lib/jellycrowd/admin/settings/api';
import type { ConfigKey, ConfigSnapshot } from '@/lib/jellycrowd/admin/settings/config';
import {
  formOps, initialDraft, sameDraft, tickWithin, type Choice, type Draft, type DraftValue, type FieldGroup, type FieldSpec, type FormResult, type LinkDraft, type SecretDraft,
} from '@/lib/jellycrowd/admin/settings/form';
import { isRedacted } from '@/lib/jellycrowd/admin/settings/merge';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import { colors, font, space } from '../../theme';
import { SelectMenu, SmallButton } from '../controls';
import { SettingsCard } from './Frame';
import { CheckField, ColorInput, FieldFrame, Input, LinksEditor, pickFile, SecretInput } from './inputs';
import { fieldHint, fieldLabel } from '@/lib/jellycrowd/admin/settings/labels';

const hintOf = (spec: FieldSpec) => (spec.hint ? fieldHint(spec.key) : undefined);
const choiceLabel = (c: Choice) => (c.label ? t(c.label) : c.text ?? c.value);

export interface ConfigFormState {
  snapshot: ConfigSnapshot;
  draft: Draft;
  result: FormResult;
  setField(key: ConfigKey, value: DraftValue): void;
  tick(key: ConfigKey, checked: boolean): void;
  discard(): void;
  /** The field whose last box could not be unticked (one must stay ticked). */
  refused: ConfigKey | null;
}

/** The draft of a form over `snapshot`; reset whenever a new snapshot arrives (a save, a reload). */
export function useConfigForm(groups: readonly FieldGroup[], snapshot: ConfigSnapshot, onEdit?: () => void, keepEdits?: { current: boolean }): ConfigFormState {
  const initial = useMemo(() => initialDraft(groups, snapshot), [groups, snapshot]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [refused, setRefused] = useState<ConfigKey | null>(null);
  const previous = useRef(initial);
  useEffect(() => {
    const before = previous.current;
    previous.current = initial;
    setRefused(null);
    // A save of other settings (the emergency switches) keeps what is being edited here;
    // a save of this form, or a reload after a conflict, starts over from the server.
    if (keepEdits?.current) {
      keepEdits.current = false;
      setDraft((d) => {
        const next = { ...initial };
        for (const key of Object.keys(d)) if (!sameDraft(d[key], before[key])) next[key] = d[key]!;
        return next;
      });
    } else {
      setDraft(initial);
    }
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const result = useMemo(() => formOps(groups, snapshot, initial, draft), [groups, snapshot, initial, draft]);
  const setField = useCallback((key: ConfigKey, value: DraftValue) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setRefused(null);
    onEdit?.();
  }, [onEdit]);
  const tick = useCallback((key: ConfigKey, checked: boolean) => {
    setDraft((d) => {
      const next = tickWithin(groups, d, key, checked);
      setRefused(next ? null : key);
      return next ?? d;
    });
    onEdit?.();
  }, [groups, onEdit]);
  const discard = useCallback(() => { setDraft(initial); setRefused(null); }, [initial]);
  return { snapshot, draft, result, setField, tick, discard, refused };
}

/** An image address, with "Importer une image" (Branding/Upload) filling it. */
function ImageField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  const [state, setState] = useState<{ busy: boolean; note: string | null; error: boolean }>({ busy: false, note: null, error: false });
  const upload = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    const problem = brandingFileProblem(file.name, file.size);
    if (problem) {
      setState({ busy: false, note: t(problem === 'type' ? 'settings.appearance.fileType' : 'settings.appearance.fileSize'), error: true });
      return;
    }
    setState({ busy: true, note: null, error: false });
    try {
      const url = await uploadBrandingImage(settingsTransport, file, file.name);
      if (url) onChange(url);
      setState({ busy: false, note: t('settings.appearance.uploaded'), error: false });
    } catch {
      setState({ busy: false, note: t('settings.appearance.uploadFailed'), error: true });
    }
  };
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <View style={{ flexGrow: 1, flexBasis: 260 }}>
          <Input label={label} value={value} onChangeText={onChange} placeholder="https://…" />
        </View>
        <SmallButton title={state.busy ? t('settings.appearance.uploading') : t('settings.appearance.upload')} icon="cloud-upload-outline"
          label={`${t('settings.appearance.upload')} : ${label}`} busy={state.busy} onPress={() => void upload()} />
      </View>
      {state.note ? <Text role={state.error ? 'alert' : 'status'} style={{ color: state.error ? colors.danger : colors.textDim, fontSize: font.small }}>{state.note}</Text> : null}
    </View>
  );
}

/**
 * A Radarr / Sonarr choice (root folder, quality or language profile): the instance's
 * list once "Connecter" answered, and the saved value kept selectable meanwhile
 * (Web/admin.js:550-576).
 */
function ServarrField({ spec, label, value, onChange, resources }: {
  spec: Extract<FieldSpec, { kind: 'servarr' }>;
  label: string;
  value: string;
  onChange(v: string): void;
  resources: ServarrResources | null | undefined;
}) {
  const list = !resources ? [] : spec.resource === 'root' ? resources.RootFolders : spec.resource === 'quality' ? resources.QualityProfiles : resources.LanguageProfiles;
  const options = [
    ...(spec.none ? [{ value: '', label: t(spec.none) }] : []),
    ...list.map((r) => ({ value: spec.resource === 'root' ? r.Name : String(r.Id), label: r.Name })),
  ];
  const saved = value !== '' && !(spec.resource !== 'root' && value === '0');
  if (saved && !options.some((o) => o.value === value)) {
    options.push({ value, label: spec.resource === 'root' ? value : t('settings.download.savedId', { id: value }) });
  }
  return <SelectMenu label={label} value={value} options={options} onChange={onChange} placeholder={t('settings.choices.choose')} minWidth={260} />;
}

function Field({ spec, form, servarr }: { spec: FieldSpec; form: ConfigFormState; servarr?: Partial<Record<'radarr' | 'sonarr', ServarrResources | null>> }) {
  const label = fieldLabel(spec.key);
  const hint = hintOf(spec);
  const value = form.draft[spec.key];
  const error = form.result.errors[spec.key] ?? null;
  const set = (v: DraftValue) => form.setField(spec.key, v);
  switch (spec.kind) {
    case 'check':
      return (
        <CheckField label={label} hint={hint} checked={value === true} onChange={(v) => (spec.atLeastOne ? form.tick(spec.key, v) : set(v))}
          warning={form.refused === spec.key ? t('settings.errors.atLeastOne') : null} />
      );
    case 'secret': {
      const snap = form.snapshot[spec.key];
      return (
        <FieldFrame label={label} hint={hint}>
          <SecretInput label={label} isSet={isRedacted(snap) && snap.set} value={value as SecretDraft} onChange={set} multiline={spec.multiline} placeholder={spec.placeholder} />
        </FieldFrame>
      );
    }
    case 'select': {
      const options = spec.choices.map((c) => ({ value: c.value, label: choiceLabel(c) }));
      const current = String(value ?? '');
      // A value outside the list (an older or hand-edited configuration) stays selectable.
      if (!options.some((o) => o.value === current)) options.push({ value: current, label: t('settings.choices.current', { value: current || '-' }) });
      return (
        <FieldFrame label={label} hint={hint}>
          <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
            <SelectMenu label={label} value={current} options={options} onChange={set} placeholder={t('settings.choices.choose')} minWidth={260} />
          </View>
        </FieldFrame>
      );
    }
    case 'servarr':
      return (
        <FieldFrame label={label} hint={hint}>
          <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
            <ServarrField spec={spec} label={label} value={String(value ?? '')} onChange={set} resources={servarr?.[spec.service]} />
          </View>
        </FieldFrame>
      );
    case 'color':
      return <FieldFrame label={label} hint={hint}><ColorInput label={label} value={String(value ?? '')} onChange={set} /></FieldFrame>;
    case 'image':
      return <FieldFrame label={label} hint={hint}><ImageField label={label} value={String(value ?? '')} onChange={set} /></FieldFrame>;
    case 'links':
      return <FieldFrame label={label} hint={hint}><LinksEditor links={value as LinkDraft[]} onChange={set} /></FieldFrame>;
    case 'int':
    case 'gib':
      return (
        <FieldFrame label={label} hint={hint} error={error}>
          <Input label={label} value={String(value ?? '')} onChangeText={set} invalid={!!error} numeric width={160} />
        </FieldFrame>
      );
    case 'area':
      return (
        <FieldFrame label={label} hint={hint}>
          <Input label={label} value={String(value ?? '')} onChangeText={set} placeholder={spec.placeholder} multiline mono={spec.code} />
        </FieldFrame>
      );
    default:
      return (
        <FieldFrame label={label} hint={hint}>
          <Input label={label} value={String(value ?? '')} onChangeText={set} placeholder={'placeholder' in spec ? spec.placeholder : undefined} />
        </FieldFrame>
      );
  }
}

/** The form's blocks, in order; `after` adds a screen's own controls under a block. */
export function ConfigForm({ groups, form, after, servarr }: {
  groups: readonly FieldGroup[];
  form: ConfigFormState;
  after?(groupId: string): ReactNode;
  servarr?: Partial<Record<'radarr' | 'sonarr', ServarrResources | null>>;
}) {
  return (
    <View style={{ gap: space.lg }}>
      {groups.filter((g) => !g.when || g.when(form.draft)).map((g) => (
        <SettingsCard key={g.id} heading={g.heading ? t(g.heading) : undefined} intro={g.intro ? t(g.intro) : undefined}
          label={g.heading ? t(g.heading) : fieldLabel(g.fields[0]!.key)}>
          {g.fields.map((spec) => <Field key={spec.key} spec={spec} form={form} servarr={servarr} />)}
          {after?.(g.id)}
        </SettingsCard>
      ))}
    </View>
  );
}
