// "Éditer les métadonnées", as jellyfin-web 12.1's editor (src/components/metadataEditor/): the fields of the item's
// kind (lib/jellyfin/metadataEdit.ts visibleFields), its lists (genres, tags, studios), its people, its external
// ids, its metadata settings (language, country, the item locked, the fields Jellyfin may still change); "Sauvegarder"
// posts the whole item back (itemFromForm: every field, unchanged ones included, as Jellyfin wipes a field left out).

import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { currentLang, t } from '@/i18n';
import { api, jellyfin } from '@/lib/jellyfin';
import { itemAdminApi } from '@/lib/jellyfin/itemAdmin';
import {
  AIR_DAYS, FORMATS_3D, formFromItem, itemFromForm, lockableFields, SERIES_STATUSES, visibleFields, type EditableItem, type EditPerson, type MetadataForm,
} from '@/lib/jellyfin/metadataEdit';
import { useAsync } from '@/lib/useAsync';
import { DateField, Message, SelectField, TextField, Toggle } from '../../jellycrowd/member/Fields';
import { Modal } from '../../jellycrowd/member/Modal';
import { Button, IconButton } from '../../kit';
import { colors, font, pill, radius, space } from '../../theme';

const PERSON_TYPES = ['Actor', 'Director', 'Writer', 'Producer', 'GuestStar', 'Composer'] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body, fontWeight: '800' }}>{title}</Text>
      {children}
    </View>
  );
}

/** Two or three fields side by side where there is room. */
function Row({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{children}</View>;
}

function Cell({ children, width = 220 }: { children: ReactNode; width?: number }) {
  return <View style={{ flexGrow: 1, flexBasis: width, minWidth: Math.min(width, 200) }}>{children}</View>;
}

/** A list of words (genres, tags, studios): chips that go, a field and "Ajouter" that come. */
function Chips({ label, values, onChange }: { label: string; values: string[]; onChange(v: string[]): void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
    setDraft('');
  };
  return (
    <View style={{ gap: space.sm }}>
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{label}</Text>
      <View role="list" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        {values.map((v) => (
          <View key={v} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.md, borderRadius: pill(999), backgroundColor: colors.surfaceHigh }}>
            <Text style={{ color: colors.text, fontSize: font.small }}>{v}</Text>
            <IconButton icon="close" size={32} label={t('media.metadata.remove', { value: v })} onPress={() => onChange(values.filter((x) => x !== v))} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <View style={{ flex: 1 }}><TextField label={t('media.metadata.newValue', { list: label })} value={draft} onChange={setDraft} /></View>
        <Button title={t('media.metadata.addTo', { list: label })} kind="secondary" icon="add" onPress={add} disabled={!draft.trim()} />
      </View>
    </View>
  );
}

function People({ people, onChange }: { people: EditPerson[]; onChange(p: EditPerson[]): void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [type, setType] = useState<string>('Actor');
  const typeName = (k: string | null | undefined) => ((PERSON_TYPES as readonly string[]).includes(k ?? '') ? t(`media.metadata.personTypes.${k}` as 'media.metadata.personTypes.Actor') : k ?? '');
  return (
    <View style={{ gap: space.sm }}>
      <View role="list" aria-label={t('media.metadata.people')} style={{ gap: 2 }}>
        {people.map((p, i) => (
          <View key={`${p.Name}${i}`} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.text, fontSize: font.body }}>{p.Name}</Text>
              <Text style={{ color: colors.textDim, fontSize: 12 }}>{[typeName(p.Type), p.Role].filter(Boolean).join(' · ')}</Text>
            </View>
            <IconButton icon="trash-outline" size={36} label={t('media.metadata.removePerson', { name: p.Name })} onPress={() => onChange(people.filter((_, j) => j !== i))} />
          </View>
        ))}
      </View>
      <Row>
        <Cell><TextField label={t('media.metadata.personName')} value={name} onChange={setName} /></Cell>
        <Cell width={160}><SelectField label={t('media.metadata.personType')} value={type} onChange={setType} options={PERSON_TYPES.map((k) => ({ value: k, label: typeName(k) }))} /></Cell>
        <Cell><TextField label={t('media.metadata.personRole')} hint={t('media.metadata.personRoleHelp')} value={role} onChange={setRole} /></Cell>
      </Row>
      <View style={{ flexDirection: 'row' }}>
        <Button title={t('media.metadata.addPerson')} kind="secondary" icon="person-add-outline" disabled={!name.trim()}
          onPress={() => { onChange([...people, { Name: name.trim(), Role: role.trim() || null, Type: type }]); setName(''); setRole(''); }} />
      </View>
    </View>
  );
}

export function MetadataEditor({ itemId, title, onClose, onDone }: { itemId: string; title: string; onClose(): void; onDone(text: string): void }) {
  const item = useAsync((signal) => api.item(jellyfin, itemId, signal) as Promise<EditableItem>, [itemId]);
  const info = useAsync((signal) => itemAdminApi.editorInfo(jellyfin, itemId, signal), [itemId]);
  const [form, setForm] = useState<MetadataForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (item.data && !form) setForm(formFromItem(item.data)); }, [item.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof MetadataForm>(key: K) => (value: MetadataForm[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  const save = async () => {
    if (!item.data || !form) return;
    setBusy(true);
    setFailed(false);
    try {
      await itemAdminApi.saveItem(jellyfin, itemId, itemFromForm(item.data, form));
      onDone(t('media.metadata.saved', { title: form.name || title }));
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  const body = (() => {
    if (item.error) return <Message text={t('media.metadata.failed')} tone="error" />;
    if (!item.data || !form) return <ActivityIndicator color={colors.accent} accessibilityLabel={t('media.metadata.loading')} />;
    const it = item.data;
    const v = visibleFields(it);
    const ratings = [...new Set([...(info.data?.ParentalRatingOptions ?? []).map((r) => r.Name), form.officialRating, form.customRating].filter(Boolean))];
    const ratingOptions = [{ value: '', label: '' }, ...ratings.map((r) => ({ value: r, label: r }))];
    const languages = [{ value: '', label: '' }, ...(info.data?.Cultures ?? []).map((c) => ({ value: c.TwoLetterISOLanguageName, label: c.DisplayName }))
      .sort((a, b) => a.label.localeCompare(b.label, currentLang()))];
    const countries = [{ value: '', label: '' }, ...(info.data?.Countries ?? []).map((c) => ({ value: c.TwoLetterISORegionName, label: c.DisplayName }))
      .sort((a, b) => a.label.localeCompare(b.label, currentLang()))];
    return (
      <>
        {v.path ? <Text selectable style={{ color: colors.textDim, fontSize: font.small }}><Text style={{ fontWeight: '600' }}>{t('media.metadata.path')} : </Text>{it.Path}</Text> : null}
        <Row>
          <Cell><TextField label={t('media.metadata.name')} value={form.name} onChange={set('name')} /></Cell>
          {v.originalTitle ? <Cell><TextField label={t('media.metadata.originalTitle')} value={form.originalTitle} onChange={set('originalTitle')} /></Cell> : null}
        </Row>
        <Row>
          <Cell><TextField label={t('media.metadata.sortName')} value={form.sortName} onChange={set('sortName')} /></Cell>
          {v.originalLanguage ? <Cell><SelectField label={t('media.metadata.originalLanguage')} value={form.originalLanguage} onChange={set('originalLanguage')} options={languages} /></Cell> : null}
        </Row>
        <Row>
          <Cell width={170}><DateField label={t('media.metadata.dateAdded')} value={form.dateAdded} onChange={set('dateAdded')} /></Cell>
          <Cell width={170}><DateField label={t('media.metadata.premiereDate')} value={form.premiereDate} onChange={set('premiereDate')} /></Cell>
          {v.endDate ? <Cell width={170}><DateField label={t('media.metadata.endDate')} value={form.endDate} onChange={set('endDate')} /></Cell> : null}
          <Cell width={110}><TextField label={t('media.metadata.year')} value={form.year} onChange={(x) => set('year')(x.replace(/\D/g, '').slice(0, 4))} /></Cell>
        </Row>
        {v.seriesFields ? (
          <>
            <Row>
              <Cell width={180}><SelectField label={t('media.metadata.status')} value={form.status} onChange={set('status')}
                options={[{ value: '', label: '' }, ...SERIES_STATUSES.map((s) => ({ value: s, label: t(`media.metadata.statuses.${s}`) }))]} /></Cell>
              <Cell width={140}><TextField label={t('media.metadata.airTime')} value={form.airTime} onChange={set('airTime')} /></Cell>
              <Cell width={140}><TextField label={t('media.metadata.seriesRuntime')} value={form.seriesRuntime} onChange={(x) => set('seriesRuntime')(x.replace(/\D/g, ''))} /></Cell>
            </Row>
            <View style={{ gap: space.xs }}>
              <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{t('media.metadata.airDays')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
                {AIR_DAYS.map((d) => (
                  <Toggle key={d} label={t(`media.metadata.days.${d}`)} value={form.airDays.includes(d)}
                    onChange={(on) => set('airDays')(on ? AIR_DAYS.filter((x) => x === d || form.airDays.includes(x)) : form.airDays.filter((x) => x !== d))} />
                ))}
              </View>
            </View>
          </>
        ) : null}
        <Row>
          <Cell width={150}><TextField label={t('media.metadata.communityRating')} value={form.communityRating} onChange={set('communityRating')} /></Cell>
          {v.criticRating ? <Cell width={150}><TextField label={t('media.metadata.criticRating')} value={form.criticRating} onChange={set('criticRating')} /></Cell> : null}
          {v.parentIndexNumber ? <Cell width={150}><TextField label={t('media.metadata.seasonNumber')} value={form.parentIndexNumber} onChange={(x) => set('parentIndexNumber')(x.replace(/\D/g, ''))} /></Cell> : null}
          {v.indexNumber ? <Cell width={150}><TextField label={t(it.Type === 'Season' ? 'media.metadata.seasonNumber' : 'media.metadata.episodeNumber')} value={form.indexNumber} onChange={(x) => set('indexNumber')(x.replace(/\D/g, ''))} /></Cell> : null}
        </Row>
        {v.specialEpisode ? (
          <Section title={t('media.metadata.special')}>
            <Row>
              <Cell width={150}><TextField label={t('media.metadata.airsBeforeSeason')} value={form.airsBeforeSeason} onChange={(x) => set('airsBeforeSeason')(x.replace(/\D/g, ''))} /></Cell>
              <Cell width={150}><TextField label={t('media.metadata.airsAfterSeason')} value={form.airsAfterSeason} onChange={(x) => set('airsAfterSeason')(x.replace(/\D/g, ''))} /></Cell>
              <Cell width={150}><TextField label={t('media.metadata.airsBeforeEpisode')} value={form.airsBeforeEpisode} onChange={(x) => set('airsBeforeEpisode')(x.replace(/\D/g, ''))} /></Cell>
            </Row>
          </Section>
        ) : null}
        {v.displayOrder ? (
          <SelectField label={t('media.metadata.displayOrder')} hint={it.Type === 'Series' ? t('media.metadata.displayOrderHelp') : null} value={form.displayOrder} onChange={set('displayOrder')}
            options={v.displayOrder.map((o) => ({ value: o, label: t(`media.metadata.orders.${o}` as 'media.metadata.orders.absolute') }))} />
        ) : null}
        <Row>
          <Cell><SelectField label={t('media.metadata.officialRating')} value={form.officialRating} onChange={set('officialRating')} options={ratingOptions} /></Cell>
          <Cell><SelectField label={t('media.metadata.customRating')} value={form.customRating} onChange={set('customRating')} options={ratingOptions} /></Cell>
        </Row>
        {v.aspectRatio || v.video3D ? (
          <Row>
            {v.aspectRatio ? <Cell width={160}><TextField label={t('media.metadata.aspectRatio')} value={form.aspectRatio} onChange={set('aspectRatio')} /></Cell> : null}
            {v.video3D ? <Cell width={160}><SelectField label={t('media.metadata.format3d')} value={form.video3DFormat} onChange={set('video3DFormat')}
              options={FORMATS_3D.map((f) => ({ value: f, label: f ? ({ HalfSideBySide: 'HSBS', HalfTopAndBottom: 'HTAB', FullSideBySide: 'FSBS', FullTopAndBottom: 'FTAB', MVC: 'MVC' } as Record<string, string>)[f]! : '' }))} /></Cell> : null}
          </Row>
        ) : null}
        <TextField label={t('media.metadata.overview')} value={form.overview} onChange={set('overview')} multiline />
        <TextField label={t('media.metadata.tagline')} value={form.tagline} onChange={set('tagline')} />

        <Section title={t('media.metadata.genres')}><Chips label={t('media.metadata.genres')} values={form.genres} onChange={set('genres')} /></Section>
        <Section title={t('media.metadata.tags')}><Chips label={t('media.metadata.tags')} values={form.tags} onChange={set('tags')} /></Section>
        <Section title={t('media.metadata.studios')}><Chips label={t('media.metadata.studios')} values={form.studios} onChange={set('studios')} /></Section>
        {v.people ? <Section title={t('media.metadata.people')}><People people={form.people} onChange={set('people')} /></Section> : null}

        <Section title={t('media.metadata.externalIds')}>
          <Row>
            {(info.data?.ExternalIdInfos ?? []).map((k) => (
              <Cell key={`${k.Key}${k.Type ?? ''}`}>
                <TextField label={t('media.metadata.externalId', { name: k.Type ? `${k.Name} ${k.Type}` : k.Name })} value={form.providerIds[k.Key] ?? ''}
                  onChange={(x) => set('providerIds')({ ...form.providerIds, [k.Key]: x })} />
              </Cell>
            ))}
          </Row>
        </Section>

        <Section title={t('media.metadata.settings')}>
          <Row>
            <Cell><SelectField label={t('media.metadata.language')} hint={t('media.metadata.inherit')} value={form.language} onChange={set('language')} options={languages} /></Cell>
            <Cell><SelectField label={t('media.metadata.country')} value={form.country} onChange={set('country')} options={countries} /></Cell>
          </Row>
          <Toggle label={t('media.metadata.lockData')} value={form.lockData} onChange={set('lockData')} />
          <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{t('media.metadata.enabledFields')}</Text>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('media.metadata.enabledFieldsHelp')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
            {lockableFields(it).map((f) => (
              <Toggle key={f} label={t(`media.metadata.fields.${f}` as 'media.metadata.fields.Name')} value={form.enabledFields.includes(f)}
                onChange={(on) => set('enabledFields')(on ? lockableFields(it).filter((x) => x === f || form.enabledFields.includes(x)) : form.enabledFields.filter((x) => x !== f))} />
            ))}
          </View>
        </Section>
        <Message text={failed ? t('media.metadata.saveFailed') : null} tone="error" />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Button title={t('media.metadata.save')} icon="save-outline" busy={busy} onPress={() => void save()} />
        </View>
      </>
    );
  })();

  return (
    <Modal title={t('media.metadata.title', { title })} onClose={onClose} closeLabel={t('media.metadata.close')} width={860}>
      {body}
    </Modal>
  );
}
