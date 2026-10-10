// Placeholders while a list loads: the shapes of what is coming, breathing softly (still
// when the reader asks for less motion), rather than a spinner.

import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, View, type DimensionValue } from 'react-native';
import { MOTION, NATIVE_DRIVER, reduceMotion } from '@/lib/motion';
import { colors } from './theme';

/** Its content fades between two levels, for as long as it shows. */
export function Pulse({ children, label }: { children: ReactNode; label: string }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion()) return;
    const ease = Easing.inOut(Easing.quad);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 0.45, duration: MOTION.pulse, easing: ease, useNativeDriver: NATIVE_DRIVER }),
      Animated.timing(v, { toValue: 1, duration: MOTION.pulse, easing: ease, useNativeDriver: NATIVE_DRIVER }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View role="progressbar" aria-label={label} aria-busy style={{ opacity: v }}>
      {children}
    </Animated.View>
  );
}

/** One grey shape. */
export function Bone({ width, height, rounded = 4 }: { width: DimensionValue; height: number; rounded?: number }) {
  return <View style={{ width, height, borderRadius: rounded, backgroundColor: colors.surfaceHigh }} />;
}
