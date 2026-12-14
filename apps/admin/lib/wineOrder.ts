/**
 * Wine list order inside one section (Admin > Wine), for Move up, Move down
 * and drag to reorder.
 *
 * A section's order is the list of all its wine ids, hidden ones included
 * (off the menu, or left out by a search). Staff only see some of them, so a
 * move is always "put this wine just before / just after that visible wine",
 * and the hidden wines keep their place among the others. Before 2026-12-14 a
 * move swapped with the next wine in the whole section, so a tap next to a
 * hidden wine changed nothing on screen.
 *
 * Saving gives the section positions 1, 2, 3... (see reorder_wines, 0072), so
 * two wines can never share a position again after a move.
 */

export interface Placed {
  id: string;
  position: number;
}

/** Ids in the order shown: by position, ties kept in the order given. */
export function orderOf(rows: readonly Placed[]): string[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => a.r.position - b.r.position || a.i - b.i)
    .map(({ r }) => r.id);
}

/**
 * The full order with `moved` taken out and put back just before `target`
 * (or just after it). Returns the same order when either id is missing or
 * they are the same wine.
 */
export function placeNear(order: readonly string[], moved: string, target: string, side: 'before' | 'after'): string[] {
  if (moved === target || !order.includes(moved) || !order.includes(target)) return [...order];
  const rest = order.filter((id) => id !== moved);
  const at = rest.indexOf(target) + (side === 'after' ? 1 : 0);
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

/**
 * Move up (-1) or Move down (+1) past the nearest wine staff can see.
 * `visible` is what is on screen in this section. Returns null when the wine
 * is already first or last of what is shown.
 */
export function moveVisible(order: readonly string[], visible: ReadonlySet<string>, id: string, direction: -1 | 1): string[] | null {
  const shown = order.filter((x) => visible.has(x) || x === id);
  const idx = shown.indexOf(id);
  const neighbour = shown[idx + direction];
  if (idx < 0 || !neighbour) return null;
  return placeNear(order, id, neighbour, direction < 0 ? 'before' : 'after');
}

/**
 * Drag to reorder: the visible wines in their new order (as dropped) become
 * the full order, hidden wines kept where they were relative to the wine
 * that followed them.
 */
export function dropVisible(order: readonly string[], visibleAfter: readonly string[], moved: string): string[] {
  const idx = visibleAfter.indexOf(moved);
  if (idx < 0) return [...order];
  const next = visibleAfter[idx + 1];
  if (next) return placeNear(order, moved, next, 'before');
  const prev = visibleAfter[idx - 1];
  if (prev) return placeNear(order, moved, prev, 'after');
  // Nothing else visible: nothing to move relative to.
  return [...order];
}

/** New positions (1, 2, 3...) for an order, only for the wines whose number changes. */
export function renumber(order: readonly string[], current: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  order.forEach((id, i) => {
    if (current.get(id) !== i + 1) out.set(id, i + 1);
  });
  return out;
}

/** Where to drop, from the pointer's y and the middles of the other rows (top to bottom). */
export function dropIndex(pointerY: number, middles: readonly number[]): number {
  let i = 0;
  while (i < middles.length && pointerY > middles[i]) i++;
  return i;
}
