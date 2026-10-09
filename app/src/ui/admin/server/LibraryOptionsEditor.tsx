// A library's options, as jellyfin-web's editor shows them (components/libraryoptionseditor): the plain settings as a
// settings form (ServerFields), then the plugins in lists - ticked or not, moved up or down - and, for each image
// fetchers' list, how many images of each kind to download (components/imageOptionsEditor).

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import type { FieldGroup, FormOptions } from '@/lib/jellyfin/server/form';
import type { AvailableOptions, ImageOption } from '@/lib/jellyfin/server/libraries';
import { moved, type PluginList } from '@/lib/jellyfin/server/libraryOptions';
import { Modal } from '../../jellycrowd/member/Modal';
import type { PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { Checkbox, SmallButton } from '../controls';
import { SettingsCard } from '../settings/Frame';
import { Input } from '../settings/inputs';
import { ServerFields, type ServerFormState } from './ServerForm';

/** An item type in words ("Films", "Épisodes"), or as the server writes it. */
export function typeName(type: string): string {
  const key = `server.libraries.types.${type}` as Key;
  const text = t(key);
  return text === key ? type : text;
}

function ListRow({ name, enabled, orderOnly, unordered, first, last, onToggle, onMove }: {
  name: string; enabled: boolean; orderOnly?: boolean; unordered?: boolean; first: boolean; last: boolean; onToggle(v: boolean): void; onMove(by: -1 | 1): void;
}) {
  const arrow = (by: -1 | 1, disabled: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t(by < 0 ? 'server.libraries.options.up' : 'server.libraries.options.down', { name })}
      disabled={disabled} onPress={() => onMove(by)}
      style={({ hovered }: PressState) => ({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1,
        backgroundColor: hovered && !disabled ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name={by < 0 ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text} />
    </Pressable>
  );
  return (
    <View role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 2, paddingHorizontal: space.sm,
      borderRadius: radius.sm, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flex: 1 }}>
        {orderOnly ? <Text style={{ color: colors.text, fontSize: font.body, paddingVertical: space.xs }}>{name}</Text>
          : <Checkbox label={name} checked={enabled} onChange={onToggle} />}
      </View>
      {unordered ? null : arrow(-1, first)}
      {unordered ? null : arrow(1, last)}
    </View>
  );
}

/** How many images of each kind a type downloads: one or none, or (backdrops, screenshots) a count and a width. */
function ImageOptionsDialog({ type, supported, options, defaults, onSave, onClose }: {
  type: string; supported: string[]; options: ImageOption[]; defaults: ImageOption[]; onSave(o: ImageOption[]): void; onClose(): void;
}) {
  const find = (kind: string) => options.find((o) => o.Type === kind) ?? defaults.find((o) => o.Type === kind) ?? { Type: kind, Limit: kind === 'Backdrop' ? 0 : 1, MinWidth: 0 };
  const [draft, setDraft] = useState<ImageOption[]>(() => supported.map(find));
  const set = (kind: string, patch: Partial<ImageOption>) => setDraft((d) => d.map((o) => (o.Type === kind ? { ...o, ...patch } : o)));
  const many = (kind: string) => kind === 'Backdrop' || kind === 'Screenshot';
  return (
    <Modal title={t('server.libraries.options.imageSettings', { type: typeName(type) })} onClose={onClose} closeLabel={t('admin.common.close')}>
      <View role="list" style={{ gap: space.sm }}>
        {draft.map((o) => (
          <View key={o.Type} role="listitem" style={{ gap: space.xs }}>
            {many(o.Type) ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space.md }}>
                <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600', minWidth: 140 }}>{t(`server.libraries.imageTypes.${o.Type}` as Key)}</Text>
                <View style={{ gap: 2 }}>
                  <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('server.libraries.options.maxImages')}</Text>
                  <Input compact numeric width={100} label={`${t('server.libraries.options.maxImages')} : ${o.Type}`} value={String(o.Limit)}
                    onChangeText={(v) => set(o.Type, { Limit: Math.max(0, Number.parseInt(v, 10) || 0) })} />
                </View>
                <View style={{ gap: 2 }}>
                  <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('server.libraries.options.minWidth')}</Text>
                  <Input compact numeric width={100} label={`${t('server.libraries.options.minWidth')} : ${o.Type}`} value={String(o.MinWidth)}
                    onChangeText={(v) => set(o.Type, { MinWidth: Math.max(0, Number.parseInt(v, 10) || 0) })} />
                </View>
              </View>
            ) : (
              <Checkbox label={t(`server.libraries.imageTypes.${o.Type}` as Key)} checked={o.Limit > 0} onChange={(v) => set(o.Type, { Limit: v ? 1 : 0 })} />
            )}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.libraries.options.apply')} kind="primary" icon="checkmark" onPress={() => { onSave(draft); onClose(); }} />
      </View>
    </Modal>
  );
}

export interface PluginState {
  lists: PluginList[];
  images: Record<string, ImageOption[]>;
}

/** The options: the form's blocks, then the plugins' lists (changed in `plugins`, saved with the form by the page). */
export function LibraryOptionsEditor({ groups, form, options, plugins, onPlugins, available }: {
  groups: readonly FieldGroup[];
  form: ServerFormState;
  options: FormOptions;
  plugins: PluginState;
  onPlugins(next: PluginState): void;
  available: AvailableOptions;
}) {
  const [imagesOf, setImagesOf] = useState<string | null>(null);
  const setList = (l: PluginList) => onPlugins({ ...plugins, lists: plugins.lists.map((x) => (x.id === l.id ? l : x)) });
  const typeInfo = imagesOf ? available.TypeOptions.find((x) => x.Type === imagesOf) : undefined;
  return (
    <View style={{ gap: space.lg }}>
      <ServerFields groups={groups} form={form} options={options} />
      {plugins.lists.length ? (
        <SettingsCard heading={t('server.libraries.options.plugins')}>
          {plugins.lists.map((l) => (
            <View key={l.id} role="group" aria-label={t(l.label, l.params ? { type: typeName(l.params.type!) } : undefined)} style={{ gap: space.xs }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                <Text style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '600' }}>
                  {t(l.label, l.params ? { type: typeName(l.params.type!) } : undefined)}
                </Text>
                {l.imageType ? (
                  <SmallButton title={t('server.libraries.options.imageSettingsButton')} icon="images-outline"
                    label={t('server.libraries.options.imageSettings', { type: typeName(l.imageType) })} onPress={() => setImagesOf(l.imageType!)} />
                ) : null}
              </View>
              <View role="list" style={{ gap: 4 }}>
                {l.items.map((item, i) => (
                  <ListRow key={item.name} name={item.name} enabled={item.enabled} orderOnly={l.orderOnly} unordered={l.unordered} first={i === 0} last={i === l.items.length - 1}
                    onToggle={(v) => setList({ ...l, items: l.items.map((x, j) => (j === i ? { ...x, enabled: v } : x)) })}
                    onMove={(by) => setList(moved(l, i, by))} />
                ))}
              </View>
              <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{t(l.hint)}</Text>
            </View>
          ))}
        </SettingsCard>
      ) : null}
      {imagesOf && typeInfo ? (
        <ImageOptionsDialog type={imagesOf} supported={typeInfo.SupportedImageTypes} options={plugins.images[imagesOf] ?? []} defaults={typeInfo.DefaultImageOptions}
          onSave={(o) => onPlugins({ ...plugins, images: { ...plugins.images, [imagesOf]: o } })} onClose={() => setImagesOf(null)} />
      ) : null}
    </View>
  );
}
