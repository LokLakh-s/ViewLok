// The navigation's menus, mounted once over everything by the signed-in layout:
//
// - the account menu (the sidebar's account row, the phone's avatar): beside the sidebar on
//   a computer; on a phone a sheet, the quota at its top. The guide, a report, the
//   instance's links, both ways to sign out ("Réglages" and the apps left it on 18/10/2026).
// - the phone's ≡ (its first tab, « Menu »), a side panel from the left (asked 26/10/2026; a sheet called "Plus"
//   until then): the wordmark, "TV en direct" and "J'aime", the libraries, the member's JellyCrowd pages but
//   « Mes médias » (a tab), "Réglages", "Administration", the admin's own links, then the account: the quota and
//   the same actions.
//
// Both live in NavState, so one open in a layout is still open, in its other look, after the
// window crosses into the other layout. Escape, a click outside or a choice closes them.

import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import { t } from '@/i18n';
import { adminEntries, isCurrent, panelSecondaryEntries, personalEntries, settingsEntries } from '@/lib/nav';
import { useNewsUnread } from '@/lib/news';
import { brickFeedback } from '@/bricks/installed';
import { ReportDialog } from '../jellycrowd/member/ReportDialog';
import { useNavFrame } from '../layout';
import { Menu, MenuDivider } from '../Menu';
import { colors, font, space } from '../theme';
import { MenuDrawerLinks } from './DrawerLinks';
import { Wordmark } from '../Brand';
import { useNav } from './NavState';
import { ProfileDialog } from '../kids/ProfileDialog';
import { AccountActions, Avatar, entryIcon, GroupLabel, MenuLink, MenuQuotaBlock } from './parts';
import { usePhotoChange } from '../photo/ProfilePhoto';
import { useNotice } from '../admin/Notice';

function AccountMenu({ onChangePhoto }: { onChangePhoto(): void }) {
  const nav = useNav();
  const frame = useNavFrame();
  const beside = frame.left > 0;
  const open = nav.open === 'account';
  const { remeasure } = nav;
  // The layout changed under the open menu: it goes by the account button now shown.
  useEffect(() => {
    if (!open) return undefined;
    const raf = requestAnimationFrame(remeasure);
    return () => cancelAnimationFrame(raf);
  }, [beside]); // eslint-disable-line react-hooks/exhaustive-deps
  // Beside the sidebar itself (not over its bell), level with the account row.
  const anchor = beside && nav.anchor ? { ...nav.anchor, x: 0, width: frame.left } : nav.anchor;
  return (
    <Menu open={open} anchor={anchor} label={t('nav.accountMenu')} title={nav.name} placement={beside ? 'beside' : 'end'} onClose={nav.close}>
      {/* The sidebar shows the quota already; a phone has it here, by the avatar's ring. */}
      {!beside && nav.rights.visible && nav.quota ? (
        <>
          <MenuQuotaBlock onPick={nav.close} />
          <MenuDivider />
        </>
      ) : null}
      <AccountActions onPick={nav.close} onChangePhoto={onChangePhoto} />
    </Menu>
  );
}

/** Who is signed in, over the account's part of "Plus". */
function AccountHeading() {
  const { name } = useNav();
  return (
    <View aria-hidden style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.xs }}>
      <Avatar size={28} />
      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '700' }}>{name}</Text>
    </View>
  );
}

function MoreSheet({ onChangePhoto }: { onChangePhoto(): void }) {
  const nav = useNav();
  const path = usePathname();
  const { rights, libraries } = nav;
  const secondary = [...panelSecondaryEntries(rights), ...settingsEntries(), ...adminEntries(rights)];
  const unread = useNewsUnread();
  return (
    <Menu open={nav.open === 'more'} anchor={null} placement="drawer" label={t('nav.more')} onClose={nav.close}>
      <View style={{ paddingHorizontal: space.md, paddingBottom: space.md }}><Wordmark size={22} /></View>
      {personalEntries(rights).map((e) => (
        <MenuLink key={e.id} href={e.href} icon={entryIcon(e.icon, isCurrent(e, path))} label={t(e.label)} current={isCurrent(e, path)} onPick={nav.close} />
      ))}
      {libraries.length > 0 && (
        <>
          <GroupLabel>{t('nav.libraries')}</GroupLabel>
          {libraries.map((l) => (
            <MenuLink key={l.id} href={l.href} icon={entryIcon(l.icon, path === l.href)} label={l.name} current={path === l.href} onPick={nav.close} />
          ))}
        </>
      )}
      {secondary.length > 0 && libraries.length > 0 && <MenuDivider />}
      {secondary.map((e) => (
        <MenuLink key={e.id} href={e.href} icon={entryIcon(e.icon, isCurrent(e, path))} label={t(e.label)} current={isCurrent(e, path)}
          dot={e.id === 'settings' && unread} onPick={nav.close} />
      ))}
      <MenuDrawerLinks onPick={nav.close} />
      <MenuDivider />
      <AccountHeading />
      <MenuQuotaBlock onPick={nav.close} />
      <AccountActions onPick={nav.close} onChangePhoto={onChangePhoto} />
    </Menu>
  );
}

export function NavOverlays() {
  const nav = useNav();
  const feedback = brickFeedback();
  // The profile photo changed from the account's menu: said here, the menu being closed by then.
  const notice = useNotice();
  const photo = usePhotoChange(notice.show);
  const changePhoto = () => void photo.change();
  return (
    <>
      <AccountMenu onChangePhoto={changePhoto} />
      <MoreSheet onChangePhoto={changePhoto} />
      {notice.element}
      {nav.reporting && (nav.rights.feedback && feedback ? <feedback.Dialog onClose={() => nav.setReporting(false)} /> : <ReportDialog onClose={() => nav.setReporting(false)} />)}
      {nav.profileFlow && <ProfileDialog flow={nav.profileFlow} onClose={() => nav.setProfileFlow(null)} />}
    </>
  );
}
