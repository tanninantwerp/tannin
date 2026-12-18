'use client';

import { useState } from 'react';
import { suggestTastingNote } from '@/lib/actions/wine';
import { getDb } from '@/lib/supabase';
import type { WineForNote } from '@/lib/tastingNote';

/**
 * "Suggest a tasting note": looks the bottle up on the web and puts the draft
 * straight into the tasting note field above, where staff edit it like any
 * note they typed (Sacha, 2026-12-18: copying it across made no sense).
 *
 * A note already in the field is never replaced without asking: the
 * suggestion then waits under the field with Replace and Keep mine.
 *
 * `current` is what the field holds right now (a getter for fields that keep
 * their own typing until blur).
 */
export function SuggestNote({
  wine,
  current,
  onUse,
}: {
  wine: WineForNote;
  current: string | (() => string);
  onUse: (note: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  const now = () => (typeof current === 'function' ? current() : current).trim();

  async function ask() {
    setBusy(true);
    setError(null);
    setPending(null);
    setAdded(false);
    const { data } = await getDb().auth.getSession();
    const r = await suggestTastingNote(data.session?.access_token ?? '', wine).catch(() => ({ ok: false as const, error: 'The suggestion failed.' }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (now()) setPending(r.note);
    else fill(r.note);
  }

  function fill(note: string) {
    onUse(note);
    setPending(null);
    setAdded(true);
  }

  return (
    <div className="mt-2">
      <button type="button" onClick={ask} disabled={busy} className="btn btn-quiet min-h-11 px-4">
        {busy ? 'Looking it up…' : 'Suggest a tasting note'}
      </button>
      {error && <p className="mt-2 text-sm opacity-80">{error}</p>}
      {added && !pending && <p className="mt-2 text-sm opacity-80">Suggestion added to the tasting note. Check it and change it there.</p>}
      {pending && (
        <div className="mt-2 rounded-lg border border-dashed border-current/30 p-3">
          <p className="text-sm opacity-80">There is already a note. Replace it with this suggestion?</p>
          <p className="mt-1">{pending}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => fill(pending)} className="btn btn-primary min-h-11 px-4">
              Replace
            </button>
            <button type="button" onClick={() => setPending(null)} className="btn btn-quiet min-h-11 px-4">
              Keep mine
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
