// /admin/settings opens on Général, as JellyCrowd's "Configurations" tab does.

import { Redirect } from 'expo-router';
import { settingsHref } from '@/ui/admin/settings/SettingsScreens';

export default function SettingsHome() {
  return <Redirect href={settingsHref('general')} />;
}
