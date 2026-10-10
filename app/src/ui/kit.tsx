// Base components, so screens stay about their content.

import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { colors, font, radius, shape, space } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** A Pressable's state on the web: `hovered` comes from react-native-web (mouse only). */
export type PressState = { pressed: boolean; hovered?: boolean };

/** A narrow centred column (sign-in, notices); `background`: a picture behind it, darkened so that its texts read. */
export function Screen({ children, background }: { children: ReactNode; background?: string | null }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      {background ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <Image source={{ uri: background }} resizeMode="cover" accessibilityIgnoresInvertColors style={{ width: '100%', height: '100%' }} />
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg, opacity: 0.78 }} />
        </View>
      ) : null}
      <ScrollView contentContainerStyle={{ padding: space.xl, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
        <View style={{ width: '100%', maxWidth: 440, alignSelf: 'center', gap: space.lg }}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function Body({ children, dim = false, center = false }: { children: ReactNode; dim?: boolean; center?: boolean }) {
  return (
    <Text style={{ color: dim ? colors.textDim : colors.text, fontSize: font.body, lineHeight: 22, textAlign: center ? 'center' : 'left' }}>
      {children}
    </Text>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: font.body, lineHeight: 22 }}>{children}</Text>;
}

export function Button({ title, onPress, kind = 'primary', icon, busy = false, disabled = false, label }: {
  title: string;
  onPress(): void;
  kind?: 'primary' | 'secondary';
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  /** Accessible name when it says more than the title. */
  label?: string;
}) {
  const primary = kind === 'primary';
  // Outlined buttons (the member's shapes): a border in the button's colour, nothing inside.
  const outline = shape.buttons === 'outline';
  const fg = primary ? (outline ? colors.accent : colors.accentText) : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed, hovered }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
        backgroundColor: outline ? (hovered ? colors.surfaceHigh : 'transparent') : primary ? colors.accent : hovered ? colors.border : colors.surfaceHigh,
        ...(outline ? { borderWidth: 1.5, borderColor: primary ? colors.accent : colors.border } : null),
        borderRadius: radius.md, paddingVertical: space.md - (outline ? 1.5 : 0), paddingHorizontal: space.xl,
        opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
      })}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={20} color={fg} />}
          <Text style={{ color: fg, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

/** A round icon button (over a picture, in a bar). */
export function IconButton({ icon, label, onPress, size = 40, overImage = false }: {
  icon: IconName; label: string; onPress(): void; size?: number; overImage?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ pressed, hovered }: PressState) => ({
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: overImage ? colors.scrim : hovered || pressed ? colors.surfaceHigh : 'transparent',
        opacity: pressed ? 0.8 : 1,
      })}>
      <Ionicons name={icon} size={Math.round(size * 0.55)} color={overImage ? '#fff' : colors.text} />
    </Pressable>
  );
}

/** Loading: a spinner, centred in the room it has. */
export function Loading({ label = t('common.loading') }: { label?: string }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={{ padding: space.xl, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  );
}

/** A failed load: what happened, and a way to try again. */
export function ErrorBox({ message, onRetry }: { message: string; onRetry?(): void }) {
  return (
    <View style={{ padding: space.lg, gap: space.md, alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.md }}>
      <ErrorText>{message}</ErrorText>
      {onRetry && <Button kind="secondary" icon="refresh" title={t('common.retry')} onPress={onRetry} />}
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '700' }}>{children}</Text>;
}
