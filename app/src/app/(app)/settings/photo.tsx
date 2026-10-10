// "Photo de profil" has no screen since 21/10/2026: a press on the photo in Réglages changes it (ui/photo/ProfilePhoto.tsx).
// An old address leads there.
import { Redirect } from 'expo-router';

export default function PhotoScreen() {
  return <Redirect href="/settings" />;
}
