import { useRef, type TouchEvent } from 'react';

export function useTabSwipe(select: (second: boolean) => void) {
  const start = useRef<{x: number; y: number} | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      const point = e.touches[0];
      start.current = e.touches.length === 1 &&
        !(e.target as Element).closest('input,textarea,select,.ws-matches,.ws-cover')
        ? { x: point.clientX, y: point.clientY } : null;
    },
    onTouchCancel() { start.current = null; },
    onTouchEnd(e: TouchEvent) {
      const from = start.current;
      start.current = null;
      const point = e.changedTouches[0];
      if (!from || !point || e.touches.length) return;
      const dx = point.clientX - from.x;
      if (Math.abs(dx) > Math.max(42, 1.6 * Math.abs(point.clientY - from.y))) {
        if (e.cancelable) e.preventDefault();
        select(dx < 0);
      }
    },
  };
}
