'use client';

import { useState } from 'react';
import { suggestTastingNote } from '@/lib/actions/wine';
import { getDb } from '@/lib/supabase';
import type { WineForNote } from '@/lib/tastingNote';

/**
 * "Suggest a tasting note": looks the bottle up on the web and shows a draft
 * note. Nothing changes until "Use this note"; the
 * text then lands in the tasting note field, where it can still be edited.
 */
export function SuggestNote({ wine, onUse }: { wine: WineForNote; onUse: (note: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ note: string } | null>(null);

  async function ask() {
    setBusy(true);
    setError(null);
    setDraft(null);
    const { data } = await getDb().auth.getSession();
    const r = await suggestTastingNote(data.session?.access_token ?? '', wine).catch(() => ({ ok: false as const, error: 'The suggestion failed.' }));
    setBusy(false);
    if (r.ok) setDraft({ note: r.note });
    else setError(r.error);
  }

  return (
    <div className="mt-2">
      <button type="button" onClick={ask} disabled={busy} className="btn btn-quiet min-h-11 px-4">
        {busy ? 'Looking it up…' : 'Suggest a tasting note'}
      </button>
      {error && <p className="mt-2 text-sm opacity-80">{error}</p>}
      {draft && (
        <div className="mt-2 rounded-lg border border-dashed border-current/30 p-3">
          <p className="text-xs uppercase tracking-wide opacity-70">Suggestion: check it before you use it</p>
          <p className="mt-1">{draft.note}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                onUse(draft.note);
                setDraft(null);
              }}
              className="btn btn-primary min-h-11 px-4"
            >
              Use this note
            </button>
            <button type="button" onClick={() => setDraft(null)} className="btn btn-quiet min-h-11 px-4">
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
