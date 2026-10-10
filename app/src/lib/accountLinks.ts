// The account menu's « Donner mon avis » and « Soutenir » (docs/VERSION-PUBLIQUE.md, decision 12): the administrator's
// links (Administration › Apparence: FeedbackLinkUrl, SupportLinkUrl), else a brick's, else none and the entry is
// left out. A brick's donations page keeps its words and mark when the administrator set that same page.
//
// Pure, tested in test/account-links.test.ts.

import type { ImageSourcePropType } from 'react-native';
import type { Key } from '@/i18n';
import type { AccountLinks, FeedbackFrom } from '@/bricks/types';
import { externalUrl } from './jellycrowd/links';

/** The administrator's two links, as Settings/Language serves them (blank or malformed: none). */
export interface AdminLinks {
  feedback: string | null;
  donate: string | null;
}

export function adminLinks(dto: { FeedbackLinkUrl?: string; SupportLinkUrl?: string } | null | undefined): AdminLinks {
  return { feedback: externalUrl(dto?.FeedbackLinkUrl), donate: externalUrl(dto?.SupportLinkUrl) };
}

/** « Donner mon avis »'s address, null: not shown. */
export function feedbackHref(admin: AdminLinks, brick: AccountLinks, from: FeedbackFrom): string | null {
  return admin.feedback ?? (brick.feedback ? externalUrl(brick.feedback(from)) : null);
}

export interface DonateLink {
  url: string;
  label: Key;
  /** The brick's mark; null: the core's heart. */
  mark: ImageSourcePropType | null;
}

/** « Soutenir », null: not shown. */
export function donateLink(admin: AdminLinks, brick: AccountLinks): DonateLink | null {
  const own = brick.donate ? externalUrl(brick.donate.url) : null;
  const url = admin.donate ?? own;
  if (!url) return null;
  return url === own && brick.donate ? { url, label: brick.donate.label, mark: brick.donate.mark } : { url, label: 'member.nav.donate', mark: null };
}
