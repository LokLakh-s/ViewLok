// A place above the screens for what must stay put while a screen scrolls (the selection's bar, ui/selection/
// GridScope.tsx): inside a screen's ScrollView, react-native-web's transform makes anything "fixed" scroll with the page,
// and on a phone anything absolute does. A screen hands its node here (useOverlay); AppFrame draws them over the screens.

import { createContext, Fragment, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';

type Setter = (key: string, node: ReactNode | null) => void;

const OverlayContext = createContext<Setter | null>(null);

export function OverlayHost({ children }: { children: ReactNode }) {
  const [nodes, setNodes] = useState<Readonly<Record<string, ReactNode>>>({});
  const set = useCallback<Setter>((key, node) => {
    setNodes((current) => {
      if (node === null) {
        if (!(key in current)) return current;
        const { [key]: _gone, ...rest } = current;
        return rest;
      }
      return { ...current, [key]: node };
    });
  }, []);
  return (
    <OverlayContext.Provider value={set}>
      {children}
      {Object.entries(nodes).map(([key, node]) => <Fragment key={key}>{node}</Fragment>)}
    </OverlayContext.Provider>
  );
}

/** Draws `node` over the screens while the caller is mounted (null: nothing); without a host, where the caller is. */
export function useOverlay(node: ReactNode | null): ReactNode | null {
  const set = useContext(OverlayContext);
  const key = useId();
  useEffect(() => { set?.(key, node); });
  useEffect(() => () => set?.(key, null), [set, key]);
  return set ? null : node;
}
