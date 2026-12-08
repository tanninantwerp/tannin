'use client';

import { useRef, useState } from 'react';
import { readLabelToFind } from '@/lib/actions/wine';
import { getDb } from '@/lib/supabase';
import type { LabelFields } from '@/lib/labelScan';
import { shrink } from './ScanLabel';

/**
 * "Photo of the label": for a bottle with no barcode (Sacha, 2026-12-08). The
 * phone takes or picks a photo, Workers AI reads producer, wine and year, and
 * the page finds the wine on the list with lib/labelMatch.ts. Nothing is saved.
 */
export function LabelPhoto({
  onRead,
  label = '📷 Photo of the label',
  className = 'btn btn-quiet min-h-12 px-4',
}: {
  onRead: (fields: LabelFields) => void;
  label?: string;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const image = await shrink(file);
      const { data } = await getDb().auth.getSession();
      const r = await readLabelToFind(data.session?.access_token ?? '', image);
      if (r.ok && (r.fields.producer || r.fields.name)) onRead(r.fields);
      else setMessage(r.ok ? 'Could not read a wine name on that photo. Try closer, with the label flat and lit.' : r.error);
    } catch (e) {
      setMessage(e instanceof Error && e.message ? e.message : 'Reading the label failed.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div>
      {/* No `capture`: on a phone this offers both "Take photo" and the photo library. */}
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className={`${className} w-full`}>
        {busy ? 'Reading the label…' : label}
      </button>
      {message && (
        <p role="status" className="mt-2 text-[length:var(--fs-label)] text-[var(--text-muted)]">
          {message}
        </p>
      )}
    </div>
  );
}

/** "Domaine X - Cuvée 2022", from what the label said. */
export function labelTitle(f: LabelFields): string {
  const head = f.name && f.name !== f.producer ? [f.producer, f.name].filter(Boolean).join(' - ') : f.producer || f.name || '';
  return f.vintage ? `${head} ${f.vintage}` : head;
}
