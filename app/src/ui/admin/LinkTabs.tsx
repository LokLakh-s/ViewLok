// Sub-tabs as links (each part has its address): the settings' parts (settings/Frame.tsx), and since 20/10/2026 the
// pages an entry of the menu gathers (lib/adminMenu.ts ADMIN_TAB_GROUPS, drawn by Shell.tsx AdminPage).

import { ScrollView, Text, View } from 'react-native';
import type { Href } from 'expo-router';
import { LinkBox } from '../LinkBox';
import { colors, font, radius, space } from '../theme';

export interface TabLink {
  id: string;
  href: Href;
  label: string;
}

/** Sub-tabs as links: the current one is marked (aria-current). */
export function LinkTabs({ label, tabs, current }: { label: string; tabs: TabLink[]; current: string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
      <View role="navigation" aria-label={label} style={{ flexDirection: 'row', flexGrow: 1, gap: space.xs, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        {tabs.map((tab) => {
          const on = tab.id === current;
          return (
            <LinkBox key={tab.id} href={tab.href} current={on} label={tab.label}
              style={{ paddingVertical: space.sm, paddingHorizontal: space.md, marginBottom: -1, borderBottomWidth: 2,
                borderBottomColor: on ? colors.accent : 'transparent', borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm }}
              hoverStyle={on ? null : { backgroundColor: colors.surface }}>
              <Text style={{ color: on ? colors.text : colors.textDim, fontSize: font.body, fontWeight: on ? '700' : '500' }}>{tab.label}</Text>
            </LinkBox>
          );
        })}
      </View>
    </ScrollView>
  );
}

