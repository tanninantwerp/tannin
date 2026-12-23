'use client';

import { useEffect, useRef } from 'react';

/**
 * Press and hold the drag grip before a row moves (Sacha, 2026-12-23: while
 * scrolling Wine or Bar on a phone it was too easy to move a row by accident).
 * A finger has to rest on the grip for HOLD_MS without moving more than
 * SLOP_PX; moving sooner is a scroll, and the page scrolls as usual. A mouse
 * starts at once. While a row is being dragged the page itself doesn't pan.
 */
export const HOLD_MS = 400;
export const SLOP_PX = 10;

/** True while the finger is still close enough to where it went down to count as holding. */
export function stillHolding(dx: number, dy: number, slop = SLOP_PX): boolean {
  return Math.hypot(dx, dy) <= slop;
}

type Begin = (e: React.PointerEvent<HTMLButtonElement>) => void;

export function useHoldToDrag(isDragging: () => boolean) {
  const hold = useRef<{ x: number; y: number; timer: number } | null>(null);

  useEffect(() => {
    // touch-action on the grip lets the page scroll, so once a drag has
    // started the scroll has to be stopped here (React's touch listeners are passive).
    const stop = (e: TouchEvent) => {
      if (isDragging()) e.preventDefault();
    };
    document.addEventListener('touchmove', stop, { passive: false });
    return () => document.removeEventListener('touchmove', stop);
  }, [isDragging]);

  function cancel() {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  }

  function down(e: React.PointerEvent<HTMLButtonElement>, begin: Begin) {
    if (e.button !== 0) return;
    if (e.pointerType === 'mouse') return begin(e);
    cancel();
    const el = e.currentTarget;
    const { pointerId, clientX, clientY } = e;
    const at = { clientY };
    const timer = window.setTimeout(() => {
      hold.current = null;
      navigator.vibrate?.(15);
      // A stand-in for the pointer event: what dragStart reads from it.
      begin({
        button: 0,
        pointerId,
        clientY: at.clientY,
        currentTarget: el,
        preventDefault: () => undefined,
      } as unknown as React.PointerEvent<HTMLButtonElement>);
    }, HOLD_MS);
    hold.current = { x: clientX, y: clientY, timer };
  }

  /** Returns true when the move belongs to a pending hold (and so is not a drag move). */
  function move(e: React.PointerEvent<HTMLButtonElement>): boolean {
    const h = hold.current;
    if (!h) return false;
    if (!stillHolding(e.clientX - h.x, e.clientY - h.y)) cancel();
    return true;
  }

  return { down, move, cancel };
}
