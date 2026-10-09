// /admin: beside the menu, the server's dashboard (asked 19/10/2026; before, the requests, as JellyCrowd's admin
// page); on a phone, the menu itself (ui/admin/AdminMenu.tsx), the dashboard its first entry.

import { Redirect, type Href } from 'expo-router';
import { SERVER_PAGES } from '@/lib/adminMenu';
import { AdminMenuPage, useMenuBeside } from '@/ui/admin/AdminMenu';

export default function AdminHome() {
  return useMenuBeside() ? <Redirect href={SERVER_PAGES.server as Href} /> : <AdminMenuPage />;
}
