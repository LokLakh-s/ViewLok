// /admin/kids: the child accounts, served by ViewLok's server (lib/kids.ts, GET /kids/admin…), as
// JellyCrowd 1.6's "Comptes enfant" sets them (Web/admin.js) with ViewLok's own additions
// (docs/COMPTES-ENFANTS.md, decided 02/10/2026):
//   - the Enfants library, the only one a child sees (adults see it as a category of its own);
//   - each child: its parents (who request for it), its age, its own provider account (optional), its
//     quota (set in Quotas); created as a new Jellyfin account or from an existing one; deleted with its Jellyfin
//     account (decided 02/10/2026), its name typed to confirm;
//   - the parents' codes: one forgotten is cleared here, the parent chooses another.
// Until ViewLok's server answers, JellyCrowd manages them: the section says so.

import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { brickSignIn } from '@/bricks/installed';
import { t } from '@/i18n';
import { formatBytes } from '@/lib/jellycrowd/admin/quotas';
import { adminHref } from '@/lib/jellycrowd/admin/routes';
import { CHILD_AGES, kids, type KidsAdminOverview } from '@/lib/kids';
import { useAsync } from '@/lib/useAsync';
import { ButtonLink } from '../../jellycrowd/ButtonLink';
import { kidsErrorText } from '../../kids/ProfileDialog';
import { Loading } from '../../kit';
import { colors, font, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Actions, Badge, Card, ChoiceChips, Heading, Meta, SelectMenu, SmallButton, SubTabs, TextField } from '../controls';
import { useNotice } from '../Notice';
import { Empty } from '../Shell';
import { Columns } from '../../Columns';

type Child = KidsAdminOverview['Children'][number];
type UserRow = KidsAdminOverview['Users'][number];

export const ageText = (age: number) => (age > 0 ? t('kids.admin.agePlus', { age }) : t('kids.page.allAges'));

/** A child's quota as the administrator reads it: its own, else the default (0: unlimited). */
function quotaText(child: Child, overview: KidsAdminOverview): string {
  const own = child.QuotaBytes;
  const bytes = own ?? overview.DefaultQuotaBytes;
  const size = bytes > 0 ? formatBytes(bytes) : t('kids.admin.unlimited');
  return own === null ? t('kids.admin.quotaDefault', { size }) : size;
}

interface Draft {
  mode: 'new' | 'existing';
  name: string;
  existingUserId: string | null;
  parentIds: string[];
  maxAge: number;
  provider: string;
}

const emptyDraft = (): Draft => ({ mode: 'new', name: '', existingUserId: null, parentIds: [], maxAge: 10, provider: '' });
const draftOf = (c: Child): Draft => ({ mode: 'existing', name: c.Name ?? '', existingUserId: c.UserId, parentIds: c.ParentIds, maxAge: c.MaxAge, provider: c.ProviderUsername ?? '' });

/** The parents: chips that come off, a menu that adds one (any account but a child, never the child itself). */
function ParentsField({ users, value, onChange, childId }: { users: UserRow[]; value: string[]; onChange(ids: string[]): void; childId: string | null }) {
  const nameOf = (id: string) => users.find((u) => u.Id === id)?.Name ?? t('admin.common.unknownMember');
  const candidates = users.filter((u) => !u.IsChild && u.Id !== childId && !value.includes(u.Id));
  return (
    <View style={{ gap: space.sm }}>
      <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('kids.admin.parents')}</Text>
      {value.length ? (
        <View role="list" aria-label={t('kids.admin.parents')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {value.map((id) => (
            <View key={id} role="listitem">
              <SmallButton title={nameOf(id)} icon="close" label={t('kids.admin.removeParent', { name: nameOf(id) })} onPress={() => onChange(value.filter((x) => x !== id))} />
            </View>
          ))}
        </View>
      ) : <Meta>{t('kids.admin.noParent')}</Meta>}
      {candidates.length ? (
        <SelectMenu label={t('kids.admin.addParent')} value={null} placeholder={t('kids.admin.addParent')}
          options={candidates.map((u) => ({ value: u.Id, label: u.Name }))} onChange={(id) => onChange([...value, id])} />
      ) : null}
    </View>
  );
}

function ChildEditor({ child, overview, onDone, onCancel }: {
  child: Child | null;
  overview: KidsAdminOverview;
  onDone(next: KidsAdminOverview, message: string): void;
  onCancel(): void;
}) {
  const [draft, setDraft] = useState<Draft>(child ? draftOf(child) : emptyDraft());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); setError(null); };
  // An account that may become a child: not an administrator, a child or a parent.
  const candidates = overview.Users.filter((u) => !u.IsAdministrator && !u.IsChild && !u.IsParent);
  const childId = child?.UserId ?? (draft.mode === 'existing' ? draft.existingUserId : null);

  const save = async () => {
    if (!draft.parentIds.length) return setError(t('kids.admin.needParent'));
    if (!child && draft.mode === 'new' && !draft.name.trim()) return setError(t('kids.admin.needName'));
    if (!child && draft.mode === 'existing' && !draft.existingUserId) return setError(t('kids.admin.needAccount'));
    setBusy(true);
    try {
      const provider = draft.provider.trim() || null;
      if (child) {
        const next = await kids.admin.update(child.UserId, { ParentIds: draft.parentIds, MaxAge: draft.maxAge, ProviderUsername: provider });
        onDone(next, t('kids.admin.saved', { name: child.Name ?? '' }));
      } else {
        const next = await kids.admin.create({
          ...(draft.mode === 'new' ? { Name: draft.name.trim() } : { ExistingUserId: draft.existingUserId! }),
          ParentIds: draft.parentIds, MaxAge: draft.maxAge, ProviderUsername: provider,
        });
        const name = draft.mode === 'new' ? draft.name.trim() : candidates.find((u) => u.Id === draft.existingUserId)?.Name ?? '';
        onDone(next, t('kids.admin.created', { name }));
      }
    } catch (e) {
      setError(kidsErrorText(e));
      setBusy(false);
    }
  };

  return (
    <Card label={child ? t('kids.admin.editTitle', { name: child.Name ?? '' }) : t('kids.admin.newTitle')}>
      <Heading level={3}>{child ? t('kids.admin.editTitle', { name: child.Name ?? '' }) : t('kids.admin.newTitle')}</Heading>
      {child ? null : (
        <>
          <SubTabs label={t('kids.admin.newHow')} value={draft.mode} onChange={(mode) => set({ mode })}
            tabs={[{ value: 'new', label: t('kids.admin.modeNew') }, { value: 'existing', label: t('kids.admin.modeExisting') }]} />
          {draft.mode === 'new' ? (
            <TextField label={t('kids.admin.name')} hint={t('kids.admin.nameHint')} value={draft.name} onChangeText={(name) => set({ name })} />
          ) : candidates.length ? (
            <View style={{ gap: space.xs }}>
              <SelectMenu label={t('kids.admin.account')} value={draft.existingUserId} placeholder={t('kids.admin.pickAccount')}
                options={candidates.map((u) => ({ value: u.Id, label: u.Name }))} onChange={(id) => set({ existingUserId: id })} />
              <Meta>{t('kids.admin.existingHint')}</Meta>
            </View>
          ) : <Meta>{t('kids.admin.noCandidate')}</Meta>}
        </>
      )}
      <ParentsField users={overview.Users} value={draft.parentIds} onChange={(parentIds) => set({ parentIds })} childId={childId} />
      <View style={{ gap: space.xs }}>
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('kids.admin.age')}</Text>
        <ChoiceChips label={t('kids.admin.age')} value={draft.maxAge} onChange={(maxAge) => set({ maxAge })}
          options={CHILD_AGES.map((a) => ({ value: a, label: ageText(a) }))} />
      </View>
      {/* A child's own account at the identity provider: without one, its Jellyfin account is all it has. */}
      {brickSignIn() ? (
        <TextField label={t('kids.admin.provider')} hint={t('kids.admin.providerHint')} value={draft.provider} onChangeText={(provider) => set({ provider })} />
      ) : null}
      {error ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small }}>{error}</Text> : null}
      <Actions>
        <SmallButton title={child ? t('kids.admin.save') : t('kids.admin.create')} kind="primary" icon={child ? 'save-outline' : 'add'} busy={busy} onPress={() => void save()} />
        <SmallButton title={t('kids.dialog.cancel')} onPress={onCancel} />
      </Actions>
    </Card>
  );
}

function LibraryBlock({ overview, onChanged, notify }: { overview: KidsAdminOverview; onChanged(next: KidsAdminOverview): void; notify(text: string, tone?: 'ok' | 'error'): void }) {
  const [busy, setBusy] = useState(false);
  const choose = async (libraryId: string) => {
    if (libraryId === overview.LibraryId) return;
    setBusy(true);
    try {
      const next = await kids.admin.setLibrary(libraryId);
      onChanged(next);
      notify(next.FailedChildren.length ? t('kids.admin.libraryPartial', { count: next.FailedChildren.length }) : t('kids.admin.librarySaved'), next.FailedChildren.length ? 'error' : 'ok');
    } catch (e) {
      notify(kidsErrorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card label={t('kids.admin.library')}>
      <Heading level={3}>{t('kids.admin.library')}</Heading>
      <Meta>{t('kids.admin.libraryHint')}</Meta>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap', opacity: busy ? 0.6 : 1 }}>
        <SelectMenu label={t('kids.admin.library')} value={overview.LibraryId} placeholder={t('kids.admin.libraryPick')} minWidth={260}
          options={overview.Libraries.map((l) => ({ value: l.Id, label: l.Name }))} onChange={(id) => void choose(id)} />
      </View>
    </Card>
  );
}

function PinsBlock({ overview, onChanged, notify }: { overview: KidsAdminOverview; onChanged(next: KidsAdminOverview): void; notify(text: string, tone?: 'ok' | 'error'): void }) {
  const confirm = useConfirm();
  const parents = overview.Users.filter((u) => u.IsParent);
  if (!parents.length) return null;
  const reset = async (u: UserRow) => {
    const ok = await confirm.ask({ title: t('kids.admin.pinResetTitle', { name: u.Name }), message: t('kids.admin.pinResetMessage', { name: u.Name }), confirmLabel: t('kids.admin.pinReset'), danger: true });
    if (!ok) return;
    try {
      onChanged(await kids.admin.resetPin(u.Id));
      notify(t('kids.admin.pinResetDone', { name: u.Name }));
    } catch (e) {
      notify(kidsErrorText(e), 'error');
    }
  };
  return (
    <Card label={t('kids.admin.pins')}>
      {confirm.element}
      <Heading level={3}>{t('kids.admin.pins')}</Heading>
      <Meta>{t('kids.admin.pinsHint')}</Meta>
      <View role="list" aria-label={t('kids.admin.pins')} style={{ gap: space.sm }}>
        {parents.map((u) => (
          <View key={u.Id} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap', minHeight: 36 }}>
            <Text style={{ flex: 1, minWidth: 140, color: colors.text, fontSize: font.body }}>{u.Name}</Text>
            <Badge text={u.HasPin ? t('kids.admin.pinSet') : t('kids.admin.pinUnset')} tone={u.HasPin ? 'accent' : 'neutral'} />
            {u.HasPin ? <SmallButton title={t('kids.admin.pinReset')} kind="danger" icon="key-outline" label={t('kids.admin.pinResetTitle', { name: u.Name })} onPress={() => void reset(u)} /> : null}
          </View>
        ))}
      </View>
    </Card>
  );
}

function KidsAdmin() {
  const load = useAsync(() => kids.admin.overview(), []);
  const [overview, setOverview] = useState<KidsAdminOverview | null>(null);
  const [editing, setEditing] = useState<Child | 'new' | null>(null);
  const notice = useNotice();
  const confirm = useConfirm();
  useEffect(() => { if (load.data) setOverview(load.data); }, [load.data]);
  const children = useMemo(() => [...(overview?.Children ?? [])].sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? '')), [overview]);
  if (!overview) {
    return load.error ? (
      <View style={{ gap: space.md, alignItems: 'flex-start' }}>
        <Text role="alert" style={{ color: colors.danger, fontSize: font.body }}>{kidsErrorText(load.error)}</Text>
        <SmallButton title={t('common.retry')} icon="refresh" onPress={load.reload} />
      </View>
    ) : <Loading />;
  }

  const remove = async (c: Child) => {
    const name = c.Name ?? t('admin.common.unknownMember');
    const ok = await confirm.ask({
      title: t('kids.admin.deleteTitle', { name }), message: t('kids.admin.deleteMessage', { name }), confirmLabel: t('kids.admin.delete'), danger: true,
      typed: { expected: name, prompt: t('kids.admin.deletePrompt', { name }), inputLabel: t('kids.admin.deleteInput') },
    });
    if (!ok) return;
    try {
      setOverview(await kids.admin.remove(c.UserId));
      if (editing !== 'new' && editing?.UserId === c.UserId) setEditing(null);
      notice.show(t('kids.admin.deleted', { name }));
    } catch (e) {
      notice.show(kidsErrorText(e), 'error');
    }
  };

  return (
    <View style={{ gap: space.lg }}>
      {notice.element}
      {confirm.element}
      <Meta>{t('kids.admin.hint')}</Meta>
      <LibraryBlock overview={overview} onChanged={setOverview} notify={notice.show} />
      <Heading>{t('kids.admin.children')}</Heading>
      {editing ? (
        <ChildEditor key={editing === 'new' ? 'new' : editing.UserId} child={editing === 'new' ? null : editing} overview={overview}
          onCancel={() => setEditing(null)} onDone={(next, message) => { setOverview(next); setEditing(null); notice.show(message); }} />
      ) : (
        <View style={{ alignItems: 'flex-start' }}>
          <SmallButton title={t('kids.admin.add')} kind="primary" icon="add" disabled={!overview.LibraryId} onPress={() => setEditing('new')} />
          {!overview.LibraryId ? <Meta>{t('kids.errors.kids_library_unset')}</Meta> : null}
        </View>
      )}
      {children.length === 0 ? <Empty>{t('kids.admin.empty')}</Empty> : <Columns min={480} max={4} gap={space.md}>{children.map((c) => {
        const name = c.Name ?? t('admin.common.unknownMember');
        return (
          <Card key={c.UserId} label={name}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
              <Text style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{name}</Text>
              <Badge text={ageText(c.MaxAge)} tone="gold" />
            </View>
            <Meta>{t('kids.admin.parentsLine', { names: c.ParentNames.map((n) => n ?? t('admin.common.unknownMember')).join(', ') })}</Meta>
            {brickSignIn() ? <Meta>{c.ProviderUsername ? t('kids.admin.providerLine', { username: c.ProviderUsername }) : t('kids.admin.providerNone')}</Meta> : null}
            <Meta>{t('kids.admin.quotaLine', { quota: quotaText(c, overview) })}</Meta>
            <Actions>
              <SmallButton title={t('kids.admin.edit')} icon="create-outline" label={t('kids.admin.editTitle', { name })} onPress={() => setEditing(c)} />
              <SmallButton title={t('kids.admin.delete')} kind="danger" icon="trash-outline" label={t('kids.admin.deleteTitle', { name })} onPress={() => void remove(c)} />
            </Actions>
          </Card>
        );
      })}</Columns>}
      <View style={{ alignItems: 'flex-start' }}>
        <ButtonLink href={adminHref('quotas')} kind="secondary" compact icon="pie-chart-outline" title={t('kids.admin.quotasLink')} />
      </View>
      <PinsBlock overview={overview} onChanged={setOverview} notify={notice.show} />
    </View>
  );
}

export function Kids() {
  return <KidsAdmin />;
}
