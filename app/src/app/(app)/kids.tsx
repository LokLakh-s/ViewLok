// "Mes enfants": a parent's children, served by ViewLok's server (lib/jellycrowd/children.ts). Each
// child's quota, their wish list - a film requested for them in one go, a series opened on its page
// set to request for them - and their requests, as JellyCrowd 1.6's section of "Mes demandes" shows
// them (Web/requests.js: renderChild); then the way to their profile on this device, and the parent
// code that brings it back (docs/COMPTES-ENFANTS.md, decided 02/10/2026). Reached from the account
// menu by a parent, while ViewLok's server answers.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Link } from 'expo-router';
import { t } from '@/i18n';
import { jellycrowd } from '@/lib/jellycrowd';
import { childrenApi, CHILD_REQUESTS_SHOWN, requestScopeTitle, wishRequest, type ChildOverview } from '@/lib/jellycrowd/children';
import { catalogErrorMessage, requestErrorMessage, requestRefusal } from '@/lib/jellycrowd/errors';
import { quotaSummary } from '@/lib/jellycrowd/myMediaView';
import { quotaView } from '@/lib/jellycrowd/quota';
import { requestActionsApi } from '@/lib/jellycrowd/requestActions';
import { discoverHref, myMediaHref, titleForChildHref, titleHref } from '@/lib/jellycrowd/routes';
import { statusLabel } from '@/lib/jellycrowd/status';
import type { WatchlistEntry } from '@/lib/jellycrowd/watchlist';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { isPin, kids } from '@/lib/kids';
import { useAsync } from '@/lib/useAsync';
import { refreshKidsProfile, useKidsProfile } from '@/lib/useKidsProfile';
import { StatusPill } from '@/ui/jellycrowd/Badges';
import { ButtonLink } from '@/ui/jellycrowd/ButtonLink';
import { Message, TextField, type Tone } from '@/ui/jellycrowd/member/Fields';
import { Modal } from '@/ui/jellycrowd/member/Modal';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { QuotaBar } from '@/ui/jellycrowd/member/QuotaViews';
import { kidsErrorText } from '@/ui/kids/ProfileDialog';
import { Body, Button, ErrorBox, Loading, SectionTitle } from '@/ui/kit';
import { useNav } from '@/ui/nav/NavState';
import { colors, font, radius, space } from '@/ui/theme';
import { Columns } from '@/ui/Columns';

const ageLabel = (maxAge: number) => (maxAge > 0 ? t('kids.page.age', { age: maxAge }) : t('kids.page.allAges'));

function Box({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View role="group" aria-label={label} style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      {children}
    </View>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <View role="listitem" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md, minHeight: 40 }}>{children}</View>;
}

function TitleLink({ entry }: { entry: Pick<WatchlistEntry, 'MediaType' | 'TmdbId' | 'Title'> }) {
  return (
    <Link href={titleHref(entry.MediaType, entry.TmdbId)}
      style={{ flex: 1, minWidth: 160, color: colors.text, fontSize: font.body, textDecorationLine: 'underline', textDecorationColor: colors.textDim } as object}>
      {entry.Title}
    </Link>
  );
}

/** A wish: where it stands once requested; else "Demander pour …" (a film) or "Choisir les saisons" (a series). */
function Wish({ child, entry, onRequested }: { child: ChildOverview; entry: WatchlistEntry; onRequested(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = wishRequest(child.Requests, entry);
  const request = async () => {
    setBusy(true);
    setError(null);
    try {
      await requestActionsApi.forChild(jellycrowd, {
        ChildId: child.UserId, TmdbId: entry.TmdbId, MediaType: 'movie', Title: entry.Title, PosterPath: entry.PosterPath ?? null, ReleaseDate: entry.ReleaseDate ?? null,
        Season: null, Episode: null, DesiredAt: null,
      });
      onRequested();
    } catch (e) {
      // A refusal for the child: not suited to their age, or not allowed (requests.js, childRequestError).
      setError(requestRefusal(e) === 'forbidden' ? t('kids.page.refused', { name: child.Name }) : requestErrorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Row>
      <TitleLink entry={entry} />
      {existing ? <StatusPill status={statusLabel(existing)} /> : entry.MediaType === 'tv' ? (
        <ButtonLink href={titleForChildHref('tv', entry.TmdbId, child.UserId)} kind="secondary" compact icon="albums-outline"
          title={t('kids.page.pickSeasons')} label={t('kids.page.pickSeasonsFor', { title: entry.Title, name: child.Name })} />
      ) : (
        <Button kind="secondary" icon="add-circle-outline" title={t('kids.request.requestFor', { name: child.Name })}
          label={t('kids.page.requestTitleFor', { title: entry.Title, name: child.Name })} busy={busy} onPress={() => void request()} />
      )}
      {error ? <Text role="alert" style={{ width: '100%', color: colors.danger, fontSize: font.small }}>{error}</Text> : null}
    </Row>
  );
}

function ChildCard({ child, onChanged }: { child: ChildOverview; onChanged(): void }) {
  const nav = useNav();
  const profile = useKidsProfile();
  const quota = quotaView(child.Quota);
  const requests = child.Requests.slice(0, CHILD_REQUESTS_SHOWN);
  return (
    <Box label={child.Name}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md }}>
        <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
          <Text role="heading" aria-level={2} style={{ color: colors.text, fontSize: font.title, fontWeight: '800' }}>{child.Name}</Text>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{ageLabel(child.MaxAge)}</Text>
        </View>
        <Button kind="secondary" icon="person-outline" title={t('kids.menu.switchTo', { name: child.Name })}
          onPress={() => nav.setProfileFlow({ kind: 'switch', child: { UserId: child.UserId, Name: child.Name, MaxAge: child.MaxAge }, hasPin: profile?.HasPin === true })} />
      </View>
      {quota.unlimited ? null : (
        <View style={{ gap: space.xs, maxWidth: 420 }}>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('kids.page.quota', { usage: quota.label })}</Text>
          <QuotaBar s={quotaSummary(child.Quota)} height={6} />
        </View>
      )}
      <SectionTitle>{t('kids.page.wishlist')}</SectionTitle>
      {child.Wishlist.length ? (
        <View role="list" aria-label={t('kids.page.wishlistOf', { name: child.Name })} style={{ gap: space.sm }}>
          {child.Wishlist.map((w) => <Wish key={`${w.MediaType}:${w.TmdbId}`} child={child} entry={w} onRequested={onChanged} />)}
        </View>
      ) : <Body dim>{t('kids.page.wishlistEmpty')}</Body>}
      {requests.length ? (
        <>
          <SectionTitle>{t('kids.page.requests')}</SectionTitle>
          <View role="list" aria-label={t('kids.page.requestsOf', { name: child.Name })} style={{ gap: space.sm }}>
            {requests.map((r) => (
              <Row key={r.Id}>
                <Link href={titleHref(r.MediaType, r.TmdbId)}
                  style={{ flex: 1, minWidth: 160, color: colors.text, fontSize: font.body, textDecorationLine: 'underline', textDecorationColor: colors.textDim } as object}>
                  {requestScopeTitle(r)}
                </Link>
                <StatusPill status={statusLabel(r)} />
              </Row>
            ))}
          </View>
        </>
      ) : null}
    </Box>
  );
}

/** Choosing the parent code, or changing it (the current one first). */
function PinDialog({ hasPin, onClose, onSaved }: { hasPin: boolean; onClose(): void; onSaved(): void }) {
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = tried && !isPin(pin) ? t('kids.dialog.pinInvalid') : null;
  const mismatch = tried && isPin(pin) && pin !== again ? t('kids.dialog.pinMismatch') : null;
  const currentInvalid = tried && hasPin && !isPin(current) ? t('kids.dialog.pinInvalid') : null;
  const submit = async () => {
    setTried(true);
    if (!isPin(pin) || pin !== again || (hasPin && !isPin(current))) return;
    setBusy(true);
    setError(null);
    try {
      await kids.setPin(pin, hasPin ? current : undefined);
      onSaved();
    } catch (e) {
      setError(kidsErrorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal title={t(hasPin ? 'kids.page.pinChangeTitle' : 'kids.page.pinChooseTitle')} onClose={onClose} closeLabel={t('kids.dialog.close')} width={480}>
      <Body dim>{t('kids.page.pinDialogText')}</Body>
      {hasPin ? <TextField type="pin" label={t('kids.page.pinCurrent')} value={current} onChange={(v) => { setCurrent(v); setError(null); }} invalid={currentInvalid} /> : null}
      <TextField type="pin" label={t(hasPin ? 'kids.page.pinNew' : 'kids.dialog.pin')} value={pin} onChange={(v) => { setPin(v); setError(null); }} invalid={invalid} />
      <TextField type="pin" label={t('kids.dialog.pinAgain')} value={again} onChange={(v) => { setAgain(v); setError(null); }} invalid={mismatch} />
      <Message text={error} tone="error" />
      <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap' }}>
        <Button icon="save-outline" title={t('kids.page.pinSave')} busy={busy} onPress={() => void submit()} />
        <Button kind="secondary" title={t('kids.dialog.cancel')} onPress={onClose} />
      </View>
    </Modal>
  );
}

function PinBlock() {
  const profile = useKidsProfile();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  const hasPin = profile?.HasPin === true;
  return (
    <Box label={t('kids.page.pinTitle')}>
      <SectionTitle>{t('kids.page.pinTitle')}</SectionTitle>
      <Body dim>{t(hasPin ? 'kids.page.pinSet' : 'kids.page.pinUnset')}</Body>
      <View style={{ flexDirection: 'row' }}>
        <Button kind="secondary" icon="keypad-outline" title={t(hasPin ? 'kids.page.pinChange' : 'kids.page.pinChoose')} onPress={() => { setMessage(null); setOpen(true); }} />
      </View>
      <Message text={message?.text ?? null} tone={message?.tone} />
      {open ? (
        <PinDialog hasPin={hasPin} onClose={() => setOpen(false)}
          onSaved={() => { setOpen(false); setMessage({ text: t('kids.page.pinSaved'), tone: 'ok' }); refreshKidsProfile(); }} />
      ) : null}
    </Box>
  );
}

function KidsContent() {
  const list = useAsync((signal) => childrenApi.mine(jellycrowd, signal), []);
  if (!list.data) return list.error ? <ErrorBox message={catalogErrorMessage(list.error)} onRetry={list.reload} /> : <Loading />;
  return (
    // The children (and the code) side by side as the room allows (asked 02/10/2026).
    <Columns min={560} max={3} gap={space.lg}>
      {list.data.length ? list.data.map((c) => <ChildCard key={c.UserId} child={c} onChanged={list.reload} />) : <Body dim>{t('kids.page.none')}</Body>}
      <PinBlock />
    </Columns>
  );
}

export default function KidsScreen() {
  const { access, retry } = useCatalogAccess();
  return (
    <MemberPage title={t('kids.page.title')} intro={t('kids.page.intro')} access={access} retry={retry}
      links={[{ href: myMediaHref, title: t('member.nav.myMedia'), icon: 'library-outline' }, { href: discoverHref(), title: t('catalog.nav.discover'), icon: 'compass-outline' }]}>
      {access.kind !== 'visible' ? null : <KidsContent />}
    </MemberPage>
  );
}
