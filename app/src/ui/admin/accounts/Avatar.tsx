// An account's picture (its Jellyfin user image), or its initial on a disc when it has none.

import { Image, Text, View } from 'react-native';
import { avatarUrl, type Account } from '@/lib/jellyfin/accounts';
import { colors } from '../../theme';

export function Avatar({ account, size }: { account: Pick<Account, 'Id' | 'Name' | 'PrimaryImageTag'>; size: number }) {
  const uri = avatarUrl(account, Math.round(size * 2));
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (uri) return <Image source={{ uri }} accessibilityIgnoresInvertColors style={{ ...round, backgroundColor: colors.surfaceHigh }} />;
  return (
    <View aria-hidden style={{ ...round, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ color: colors.text, fontSize: Math.round(size * 0.45), fontWeight: '700' }}>{(account.Name ?? '?').slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}
