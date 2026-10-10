// « Mes médias » and « J'aime » (asked 21/10/2026: "J'aime" moved into "Mes médias"): one page, two tabs, each with its
// address (/my-media, /liked).

import type { Href } from 'expo-router';
import { t } from '@/i18n';
import { myMediaHref } from '@/lib/jellycrowd/routes';
import { LinkTabs } from '../../admin/LinkTabs';

export const LIKED_HREF = '/liked' as Href;

export function MyMediaTabs({ current }: { current: 'owned' | 'liked' }) {
  return (
    <LinkTabs label={t('member.myMedia.tabs.label')} current={current} tabs={[
      { id: 'owned', href: myMediaHref, label: t('member.myMedia.tabs.owned') },
      { id: 'liked', href: LIKED_HREF, label: t('member.myMedia.tabs.liked') },
    ]} />
  );
}
