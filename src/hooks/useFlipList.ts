import { useLayoutEffect, useRef } from 'react';

/**
 * Lightweight FLIP animation hook for smooth real-time list reordering.
 * Attach `registerNode(id)` as the ref callback on each list item and pass the ordered `keys`.
 */
export function useFlipList(keys: string[], axis: 'y' | 'x' = 'y', durationMs = 200) {
  const nodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());

  const registerNode = (id: string) => (el: HTMLElement | null) => {
    if (el) {
      nodesRef.current.set(id, el);
    } else {
      nodesRef.current.delete(id);
    }
  };

  const keysSignature = keys.join('|');

  useLayoutEffect(() => {
    const nextRects = new Map<string, DOMRect>();
    const prevRects = prevRectsRef.current;

    for (const id of keys) {
      const el = nodesRef.current.get(id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      nextRects.set(id, rect);

      const prev = prevRects.get(id);
      if (!prev) continue;

      const delta = axis === 'y' ? prev.top - rect.top : prev.left - rect.left;
      if (Math.abs(delta) < 1 || Math.abs(delta) > 1200) continue;

      // Invert immediately without transition
      el.style.transition = 'none';
      el.style.transform = axis === 'y' ? `translate3d(0, ${delta}px, 0)` : `translate3d(${delta}px, 0, 0)`;

      // Force layout read then play smoothly to 0
      void el.getBoundingClientRect();
      requestAnimationFrame(() => {
        el.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        el.style.transform = 'translate3d(0, 0, 0)';
      });
    }

    prevRectsRef.current = nextRects;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keysSignature, axis, durationMs]);

  return registerNode;
}
