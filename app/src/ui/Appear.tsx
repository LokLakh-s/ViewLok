// What appears, appears gently (a music app's Appear): a row fades in as it rises a few points,
// a menu grows out of the "…" that opened it, a sheet rises from the bottom over a backdrop
// that fades in, a side panel slides in from the left. Played on mount, unless the reader asks for less motion.

import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';
import { MOTION, NATIVE_DRIVER, reduceMotion } from '@/lib/motion';

export type AppearKind = 'page' | 'pop' | 'sheet' | 'fade' | 'drawer';

export function useAppear(kind: AppearKind = 'page', delay = 0) {
  const t = useRef(new Animated.Value(reduceMotion() ? 1 : 0)).current;
  useEffect(() => {
    if (reduceMotion()) return;
    const run = Animated.timing(t, {
      toValue: 1, delay, duration: kind === 'pop' ? MOTION.pop : MOTION.fade, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE_DRIVER,
    });
    run.start();
    return () => run.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const from = (a: number, b: number) => t.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
  return {
    opacity: t,
    transform: kind === 'pop' ? [{ scale: from(0.96, 1) }] : kind === 'fade' ? [] : kind === 'drawer' ? [{ translateX: from(-60, 0) }]
      : [{ translateY: kind === 'sheet' ? from(40, 0) : from(6, 0) }],
  };
}

export function Appear({ kind = 'page', delay = 0, style, children, passThrough = false }: {
  kind?: AppearKind;
  /** Milliseconds before it starts (a list's rows one after the other). */
  delay?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  /** Only its content takes clicks (a layer over a backdrop that closes on click). */
  passThrough?: boolean;
}) {
  const a = useAppear(kind, delay);
  return <Animated.View pointerEvents={passThrough ? 'box-none' : 'auto'} style={[style, a]}>{children}</Animated.View>;
}
