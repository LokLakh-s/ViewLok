// The member's profile photo (lib/photo.ts; asked 21/10/2026): round, the brick's picture or the name's initial when
// there is none. It changes by a press on it in Réglages (no screen of its own), or from the account's menu: the
// browser's file chooser, then the account (or the brick that keeps it) has it. The Android app shows it but cannot pick
// one yet (no picker in the app): the website or the PC app does.

import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { imageContentType } from '@/lib/jellyfin/itemAdmin';
import { photoSource, refreshPhoto, useMyPhoto } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { base64Of, pickFile } from '../admin/settings/inputs';
import type { PressState } from '../kit';
import { colors } from '../theme';

/** Whether this app can pick a picture (the website and the PC app). */
export const canPickPhoto = Platform.OS === 'web';

/** Changing and removing the photo; `say` tells the member how it went. */
export function usePhotoChange(say: (text: string, tone: 'ok' | 'error') => void) {
  const [busy, setBusy] = useState(false);
  const change = useCallback(async () => {
    const source = photoSource();
    const file = await pickFile(source.types.join(','));
    if (!file) return;
    const type = imageContentType(file.name, file.type);
    if (!source.types.includes(type)) {
      say(t(source.words.notAPicture), 'error');
      return;
    }
    setBusy(true);
    try {
      await source.set(await base64Of(file), type);
      await refreshPhoto();
      say(t(source.words.uploaded), 'ok');
    } catch (e) {
      const status = (e as { status?: unknown } | null)?.status;
      say(t(status === 400 || status === 415 ? source.words.notAPicture : 'prefs.photo.failed'), 'error');
    } finally {
      setBusy(false);
    }
  }, [say]);
  const remove = useCallback(async () => {
    const source = photoSource();
    setBusy(true);
    try {
      await source.remove();
      await refreshPhoto();
      say(t(source.words.removed), 'ok');
    } catch {
      say(t('prefs.photo.failed'), 'error');
    } finally {
      setBusy(false);
    }
  }, [say]);
  return { busy, change, remove };
}

/** The photo, `size` points round; with `onPress`, a button that changes it (a camera badge on its corner). */
export function ProfilePhoto({ size, onPress, busy = false, label }: { size: number; onPress?(): void; busy?: boolean; label?: string }) {
  const { session } = useSession();
  const { source, initial } = useMyPhoto(session?.user.name ?? '');
  const picture = (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: source ? colors.surfaceHigh : colors.accent,
      alignItems: 'center', justifyContent: 'center' }}>
      {source ? <Image source={source} accessibilityIgnoresInvertColors style={{ width: size, height: size }} resizeMode="cover" /> : (
        <Text aria-hidden style={{ color: colors.accentText, fontSize: Math.round(size * 0.46), fontWeight: '700' }}>{initial}</Text>
      )}
      {busy ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <ActivityIndicator color="#fff" />
        </View>
      ) : null}
    </View>
  );
  if (!onPress) return picture;
  const badge = Math.max(22, Math.round(size * 0.3));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? t('prefs.photo.change')} onPress={onPress} disabled={busy}
      {...({ title: label ?? t('prefs.photo.change') } as object)}
      style={({ hovered, pressed }: PressState) => ({ borderRadius: size / 2, opacity: pressed ? 0.85 : 1, transform: [{ scale: hovered ? 1.03 : 1 }] })}>
      {picture}
      <View style={{ position: 'absolute', right: 0, bottom: 0, width: badge, height: badge, borderRadius: badge / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.surface }}>
        <Ionicons name="camera" size={Math.round(badge * 0.55)} color={colors.accentText} />
      </View>
    </Pressable>
  );
}
