'use client';

import { useState } from 'react';
import type { HoursPlace } from '@tannin/supabase';
import { HoursExceptions } from '@/components/HoursExceptions';
import { HoursEditor } from '@/components/HoursEditor';

const PLACES: { place: HoursPlace; label: string }[] = [
  { place: 'bar', label: 'Ta-nnin' },
  { place: 'shop', label: 'CE-LLAR' },
];

/**
 * Opening hours and closures for both addresses: Ta-nnin (the Visit page and
 * Google search) and CE-LLAR (the CE-LLAR page, migration 0073), one at a time
 * so a phone shows one short page. Each has its one-off days first, then its
 * regular week.
 *
 * Ta-nnin books through Zenchef, so these never touch bookings: they only
 * change what the website says. A save refreshes the website within a minute
 * (lib/supabase.ts).
 */
export function ClosuresBody() {
  const [place, setPlace] = useState<HoursPlace>('bar');

  return (
    <main className="admin-main">
      <h1 className="page-title">Opening hours</h1>
      <p className="page-dek">
        The hours on the website. Add a day the door is shut (Christmas) or a night with different hours
        (closing at 23:00 for an event) at the top; the regular week is under it.
      </p>

      <div role="tablist" aria-label="Which place" className="mt-5 flex gap-2">
        {PLACES.map((p) => (
          <button
            key={p.place}
            type="button"
            role="tab"
            aria-selected={place === p.place}
            onClick={() => setPlace(p.place)}
            className={`btn min-h-11 ${place === p.place ? 'btn-primary' : 'btn-quiet'}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Keyed so switching place loads that place's rows afresh. */}
      <div key={place} role="tabpanel">
        <HoursExceptions place={place} />
        <HoursEditor place={place} />
      </div>
    </main>
  );
}
