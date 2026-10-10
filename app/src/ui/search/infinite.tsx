// Endless grids: the page's scroll view says how far from its end the reader is; a grid
// below it registers how to load its next page, asked whenever the end comes within reach
// (scrolling, the content growing or the window resizing), and again once a page is in, in
// case the content is still short of the window.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** How close to the end (in points) the next page is asked for. */
const AHEAD = 900;

interface Infinite {
  /** The grid's way to load more; null when it cannot now (loading, done, failed). */
  register(load: (() => void) | null): void;
}

const Ctx = createContext<Infinite | null>(null);

/** For the page's ScrollView: its handlers, and the provider to wrap its content in. */
export function useInfiniteScroll() {
  const target = useRef<(() => void) | null>(null);
  const m = useRef({ y: 0, height: 0, content: 0 });
  const check = useCallback(() => {
    const { y, height, content } = m.current;
    if (height > 0 && content - (y + height) < AHEAD) target.current?.();
  }, []);
  const value = useMemo<Infinite>(() => ({
    register(load) {
      target.current = load;
      if (load) check();
    },
  }), [check]);
  return {
    value,
    scrollProps: {
      scrollEventThrottle: 64,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
        m.current = { y: contentOffset.y, height: layoutMeasurement.height, content: contentSize.height };
        check();
      },
      onLayout: (e: LayoutChangeEvent) => {
        m.current = { ...m.current, height: e.nativeEvent.layout.height };
        check();
      },
      onContentSizeChange: (_w: number, h: number) => {
        m.current = { ...m.current, content: h };
        check();
      },
    },
  };
}

export function InfiniteScope({ value, children }: { value: Infinite; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** A grid's next page, asked when the end of the page is near; `ready`: it can be asked now. */
export function useLoadMore(more: () => void, ready: boolean) {
  const ctx = useContext(Ctx);
  const latest = useRef(more);
  latest.current = more;
  useEffect(() => {
    if (!ctx) return;
    ctx.register(ready ? () => latest.current() : null);
    return () => ctx.register(null);
  }, [ctx, ready]);
}
