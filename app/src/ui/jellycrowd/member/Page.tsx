// The frame of a member's JellyCrowd page: a title (the phone's header shows it: ScreenHeader),
// a line of introduction, links to the neighbouring pages, then the content; or, when
// JellyCrowd is out of order or not open to this member, why (the catalogue's AccessGate).
// The whole width (asked 02/10/2026): the title row across it, the introduction at a readable width.

import type { ReactNode, RefObject } from 'react';
import { ScrollView, View } from 'react-native';
import type { Href } from 'expo-router';
import type { CatalogAccess } from '@/lib/jellycrowd/access';
import { Body, type IconName } from '../../kit';
import { useGutter } from '../../layout';
import { ScreenHeader } from '../../nav/ScreenHeader';
import { READABLE, space } from '../../theme';
import { ButtonLink } from '../ButtonLink';
import { AccessGate } from '../Notice';

export function MemberPage({ title, tabs, intro, access, retry, links = [], scrollRef, contentRef, children }: {
  title: string;
  /** Under the title: the page's tabs (« Mes médias » and « J'aime »). */
  tabs?: ReactNode;
  intro?: string;
  access: CatalogAccess;
  retry(): void;
  links?: { href: Href; title: string; icon: IconName }[];
  /** To scroll to a row (« Mes médias », ?focus=): the scroll view, and what a row's place is measured in. */
  scrollRef?: RefObject<ScrollView | null>;
  contentRef?: RefObject<View | null>;
  children?: ReactNode;
}) {
  const gutter = useGutter();
  const visible = access.kind === 'visible';
  return (
    <ScrollView ref={scrollRef} contentContainerStyle={{ padding: gutter, paddingVertical: space.xl }} keyboardShouldPersistTaps="handled">
      <View ref={contentRef} collapsable={false} style={{ gap: space.xl }}>
        <View style={{ gap: space.md }}>
          <ScreenHeader title={title}>
            {visible && links.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {links.map((l) => <ButtonLink key={String(l.href)} href={l.href} kind="secondary" compact icon={l.icon} title={l.title} />)}
              </View>
            )}
          </ScreenHeader>
          {tabs}
          {visible && intro ? <View style={{ maxWidth: READABLE }}><Body dim>{intro}</Body></View> : null}
        </View>
        {visible ? children : <AccessGate access={access} retry={retry} />}
      </View>
    </ScrollView>
  );
}
