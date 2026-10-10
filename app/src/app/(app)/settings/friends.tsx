// "Amis" (asked 19/10/2026, decided 20/10/2026: ViewLok's own, by code as in a music app; lib/friends.ts): the member's
// friends (remove one), their code to give (copy the link, a new code), a friend's code to type, and what they show
// their friends (what they like, what they watch: nothing by default). A link with a code (?code=) makes the one who
// opens it a friend at once, as a music app's. ViewLok's server only, never a child.

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Platform, Share, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { t } from '@/i18n';
import { siteUrl } from '@/lib/config';
import { friendLink, friendsApi, readFriendCode, type FriendDto, type FriendsMineDto } from '@/lib/friends';
import { jellycrowd } from '@/lib/jellycrowd';
import { JellyCrowdError } from '@/lib/jellycrowd/client';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { Avatar } from '@/ui/admin/accounts/Avatar';
import { Columns } from '@/ui/Columns';
import { Confirm } from '@/ui/jellycrowd/member/Confirm';
import { Message, Toggle, type Tone } from '@/ui/jellycrowd/member/Fields';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { Body, Button, ErrorBox, Loading, SectionTitle, type PressState } from '@/ui/kit';
import { colors, font, radius, space } from '@/ui/theme';

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View role="group" aria-label={title} style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <SectionTitle>{title}</SectionTitle>
      {hint ? <Body dim>{hint}</Body> : null}
      {children}
    </View>
  );
}

/** "le 20 oct. 2026". */
const sinceDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

function FriendRow({ friend, onRemove }: { friend: FriendDto; onRemove(): void }) {
  return (
    <View role="listitem" aria-label={friend.Name}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface,
        borderWidth: 1, borderColor: colors.border }}>
      <Avatar account={{ Id: friend.UserId, Name: friend.Name }} size={44} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{friend.Name}</Text>
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('member.friends.since', { date: sinceDate(friend.Since) })}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('member.friends.removeOf', { name: friend.Name })} onPress={onRemove} hitSlop={6}
        style={({ hovered, pressed }: PressState) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
          backgroundColor: hovered || pressed ? `${colors.danger}22` : 'transparent' })}>
        <Ionicons name="person-remove-outline" size={18} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

function FriendsContent() {
  const params = useLocalSearchParams<{ code?: string }>();
  const router = useRouter();
  const [data, setData] = useState<FriendsMineDto | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  const [removing, setRemoving] = useState<FriendDto | null>(null);
  const [renewing, setRenewing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await friendsApi.mine(jellycrowd));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const add = useCallback(async (input: string) => {
    const value = readFriendCode(input);
    if (!value) {
      setMessage({ text: t('member.friends.badCode'), tone: 'error' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const friend = await friendsApi.add(jellycrowd, value);
      setCode('');
      setMessage({ text: t('member.friends.nowFriends', { name: friend.Name }), tone: 'ok' });
      await load();
    } catch (e) {
      const status = e instanceof JellyCrowdError ? e.status : 0;
      setMessage({ text: t(status === 400 ? 'member.friends.ownCode' : status === 404 ? 'member.friends.unknownCode' : 'member.common.failed'), tone: 'error' });
    } finally {
      setBusy(false);
    }
  }, [load]);

  // A friend's link (?code=): friends at once, then the code leaves the address.
  useEffect(() => {
    if (!params.code) return;
    const from = params.code;
    router.setParams({ code: undefined });
    void add(from);
  }, [params.code, add, router]);

  const share = async () => {
    if (!data) return;
    const link = friendLink(siteUrl(), data.Code);
    if (Platform.OS === 'web') {
      const done = await Clipboard.setStringAsync(link).catch(() => false);
      setMessage(done ? { text: t('member.friends.linkCopied'), tone: 'ok' } : { text: t('member.common.failed'), tone: 'error' });
    } else {
      await Share.share({ message: t('member.friends.shareText', { link, code: data.Code }) }).catch(() => undefined);
    }
  };

  const setSharing = async (change: { Likes?: boolean; Watched?: boolean }) => {
    if (!data) return;
    setData({ ...data, Sharing: { ...data.Sharing, ...change } });
    try {
      const saved = await friendsApi.sharing(jellycrowd, change);
      setData((d) => (d ? { ...d, Sharing: saved } : d));
    } catch {
      setMessage({ text: t('member.common.failed'), tone: 'error' });
      void load();
    }
  };

  if (!data) return failed ? <ErrorBox message={t('member.common.failed')} onRetry={() => void load()} /> : <Loading />;
  return (
    <View style={{ gap: space.xl }}>
      <Message text={message?.text ?? null} tone={message?.tone} />
      {/* The friends first: what one comes here for, once there are some. */}
      <View style={{ gap: space.sm }}>
        <SectionTitle>{t('member.friends.mine', { count: data.Friends.length })}</SectionTitle>
        {data.Friends.length === 0 ? (
          <View style={{ alignItems: 'center', gap: space.sm, padding: space.xl, borderRadius: radius.md, backgroundColor: colors.surface, maxWidth: 720 }}>
            <Ionicons name="people-outline" size={36} color={colors.textDim} />
            <Body>{t('member.friends.none')}</Body>
            <Body dim>{t('member.friends.noneHint')}</Body>
          </View>
        ) : (
          <Columns role="list" label={t('member.friends.list')} min={300} max={3} gap={space.sm}>
            {data.Friends.map((f) => <FriendRow key={f.UserId} friend={f} onRemove={() => setRemoving(f)} />)}
          </Columns>
        )}
      </View>
      <Columns min={300} max={3} gap={space.lg}>
        <Card title={t('member.friends.myCode')} hint={t('member.friends.myCodeHint')}>
          <Text selectable accessibilityLabel={t('member.friends.myCodeLabel', { code: data.Code.split('').join(' ') })}
            style={{ color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: 3, textAlign: 'center', fontFamily: 'monospace' }}>{data.Code}</Text>
          <Button title={Platform.OS === 'web' ? t('member.friends.copyLink') : t('member.friends.sendLink')} icon="link-outline" onPress={() => void share()} />
          <Button title={t('member.friends.renew')} kind="secondary" icon="refresh" onPress={() => setRenewing(true)} />
        </Card>
        <Card title={t('member.friends.addTitle')} hint={t('member.friends.addHint')}>
          <TextInput value={code} onChangeText={setCode} placeholder="XXXXX-XXXXX" placeholderTextColor={colors.textDim} autoCapitalize="characters" autoCorrect={false}
            accessibilityLabel={t('member.friends.codeLabel')} onSubmitEditing={() => void add(code)}
            style={{ backgroundColor: colors.bg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, color: colors.text, fontSize: 20, letterSpacing: 3,
              textAlign: 'center', padding: space.md, fontFamily: 'monospace' }} />
          <Button title={t('member.friends.add')} icon="person-add-outline" busy={busy} disabled={!readFriendCode(code)} onPress={() => void add(code)} />
        </Card>
        <Card title={t('member.friends.sharingTitle')} hint={t('member.friends.sharingHint')}>
          <Toggle label={t('member.friends.shareLikes')} hint={t('member.friends.shareLikesHint')} value={data.Sharing.Likes}
            onChange={(Likes) => void setSharing({ Likes })} />
          <Toggle label={t('member.friends.shareWatched')} hint={t('member.friends.shareWatchedHint')} value={data.Sharing.Watched}
            onChange={(Watched) => void setSharing({ Watched })} />
        </Card>
      </Columns>
      {removing ? (
        <Confirm title={t('member.friends.removeTitle')} text={t('member.friends.removeText', { name: removing.Name })} confirm={t('member.friends.remove')}
          onCancel={() => setRemoving(null)} onConfirm={() => {
            const f = removing;
            setRemoving(null);
            friendsApi.remove(jellycrowd, f.UserId).then(() => {
              setMessage({ text: t('member.friends.removed', { name: f.Name }), tone: 'ok' });
              void load();
            }, () => setMessage({ text: t('member.common.failed'), tone: 'error' }));
          }} />
      ) : null}
      {renewing ? (
        <Confirm title={t('member.friends.renewTitle')} text={t('member.friends.renewText')} confirm={t('member.friends.renew')}
          onCancel={() => setRenewing(false)} onConfirm={() => {
            setRenewing(false);
            friendsApi.newCode(jellycrowd).then((r) => {
              setData((d) => (d ? { ...d, Code: r.Code } : d));
              setMessage({ text: t('member.friends.renewed'), tone: 'ok' });
            }, () => setMessage({ text: t('member.common.failed'), tone: 'error' }));
          }} />
      ) : null}
    </View>
  );
}

export default function FriendsSettingsScreen() {
  const { access, retry } = useCatalogAccess();
  return (
    <MemberPage title={t('member.friends.title')} intro={t('member.friends.intro')} access={access} retry={retry}>
      {access.kind === 'visible' ? <FriendsContent /> : null}
    </MemberPage>
  );
}
