import { useLayoutEffect, type RefObject } from 'react';

// Lists restore their scroll position when the user comes back from a detail
// screen (match list → hands → replay and back).
const positions = new Map<string, number>();

export function useScrollMemory(key: string, scrollRef?: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const target = scrollRef?.current ?? window;
    target.scrollTo(0, positions.get(key) ?? 0);
    return () => {
      positions.set(key, target instanceof HTMLElement ? target.scrollTop : window.scrollY);
    };
  }, [key, scrollRef]);
}
