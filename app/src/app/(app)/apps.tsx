// The page "Applis" moved into "Réglages" › Appli PC et téléphone on 18/10/2026 (as a music app's): its address still leads
// there (links in the guide, a bookmark).

import { Redirect } from 'expo-router';
import { prefsHrefs } from '@/lib/nav';

export default function AppsRedirect() {
  return <Redirect href={prefsHrefs.apps} />;
}
