// "Demander pour <prénom>" in a catalogue title's "…" (JellyCrowd 1.6: the request dialog's "Pour :"),
// for a parent: one entry per child the title suits (GET /kids/eligibility), opening the request
// dialog with that child chosen. Nothing for a member without children.

import { t } from '@/i18n';
import { kids } from '@/lib/kids';
import { useAsync } from '@/lib/useAsync';
import { useKidsProfile } from '@/lib/useKidsProfile';
import type { TitleAction, TitleContext } from '../jellycrowd/title/context';
import { MenuDivider, MenuItem } from '../Menu';

function Entries({ ctx, close }: { ctx: TitleContext; close(): void }) {
  const profile = useKidsProfile();
  const count = profile?.Children.length ?? 0;
  const eligibility = useAsync(
    () => (count > 0 && !ctx.isChild ? kids.eligibility(ctx.mediaType, ctx.item.TmdbId).catch(() => null) : Promise.resolve(null)),
    [count, ctx.mediaType, ctx.item.TmdbId, ctx.isChild],
  );
  const suited = (eligibility.data?.Children ?? []).filter((c) => c.Eligible);
  if (!suited.length) return null;
  return (
    <>
      <MenuDivider />
      {suited.map((c) => (
        <MenuItem key={c.UserId} icon="person-add-outline" label={t('kids.request.requestFor', { name: c.Name })}
          onPress={() => { close(); ctx.openRequest(c.UserId); }} />
      ))}
    </>
  );
}

export const REQUEST_FOR_CHILD: TitleAction = { id: 'request-for-child', MenuItems: Entries };
