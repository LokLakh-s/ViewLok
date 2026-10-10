// A card that leaves its row once done with (Reprendre: marked seen, asked 19/10/2026): a second as it is, then it
// fades away over three, then it is gone. Undone meanwhile ("Non vu"), it stays. Less motion asked: it goes after the
// same four seconds, without the fade.

import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { NATIVE_DRIVER, reduceMotion } from '@/lib/motion';

export const FADE_PAUSE_MS = 1000;
export const FADE_MS = 3000;

export function FadeAway({ leaving, onGone, children }: { leaving: boolean; onGone(): void; children: ReactNode }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    opacity.stopAnimation();
    opacity.setValue(1);
    if (!leaving) return;
    if (reduceMotion()) {
      const timer = setTimeout(() => gone.current(), FADE_PAUSE_MS + FADE_MS);
      return () => clearTimeout(timer);
    }
    const run = Animated.sequence([
      Animated.delay(FADE_PAUSE_MS),
      Animated.timing(opacity, { toValue: 0, duration: FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
    ]);
    run.start(({ finished }) => { if (finished) gone.current(); });
    return () => run.stop();
  }, [leaving, opacity]);
  return <Animated.View style={{ opacity }}>{children}</Animated.View>;
}
