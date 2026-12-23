'use client';

import { useEffect, useState } from 'react';
import { getDb } from '@/lib/supabase';
import { badgeLabel, fetchNewVoucherCount } from '@/lib/vouchersSeen';

/**
 * The red count on the home's Vouchers tile: vouchers that came in since this
 * login last opened Vouchers (lib/vouchersSeen.ts, migration 0070).
 *
 * Asked for when the home opens and again when the app comes back to the
 * front, never on a timer, so an idle iPad behind the bar costs nothing.
 */
export function NewVouchersBadge() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void fetchNewVoucherCount(getDb()).then((n) => {
        if (!cancelled) setCount(n);
      });
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (count === 0) return null;

  return (
    <span
      role="status"
      aria-label={`${count} new voucher${count === 1 ? '' : 's'} since you last opened Vouchers`}
      className="tile-badge"
    >
      {badgeLabel(count)}
    </span>
  );
}
