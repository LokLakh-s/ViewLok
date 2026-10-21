// "Guide", one of its tabs (/guide/<tab>, lib/guide.ts).

import { useLocalSearchParams } from 'expo-router';
import { GuideScreen } from '@/ui/guide/GuideScreen';

export default function GuideTabScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <GuideScreen tab={tab} />;
}
