'use client';

import { useRef, useState } from 'react';
import { readLabelToFind } from '@/lib/actions/wine';
import { getDb } from '@/lib/supabase';
import type { LabelFields } from '@/lib/labelScan';
import { ChoosePhoto, shrink } from './ScanLabel';

/**
 * "Photo of the label": for a bottle with no barcode (Sacha, 2026-12-08). The
 * phone takes or picks a photo, Workers AI reads producer, wine and year, and
 * the page finds the wine on the list with lib/labelMatch.ts. Nothing is saved.
 * The button opens the camera straight away on phones and tablets (Sacha,
 * 2026-12-19); "Choose a saved photo" under it opens the photo library.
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
  const library = useRef<HTMLInputElement>(null);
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
      if (library.current) library.current.value = '';
    }
  }

  return (
    <div>
      {/* `capture`: phones and tablets open the back camera at once; computers open the file picker. */}
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      <input ref={library} type="file" accept="image/*" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className={`${className} w-full`}>
        {busy ? 'Reading the label…' : label}
      </button>
      <ChoosePhoto onClick={() => library.current?.click()} disabled={busy} />
      {message && (
        <p role="status" className="mt-2 text-[length:var(--fs-label)] text-[var(--text-muted)]">
          {message}
        </p>
      )}
    </div>
  );
}

/** The big green look for the label photo when it is the main way to find a bottle (Sacha, 2026-12-19). */
export const LABEL_PHOTO_MAIN = 'btn btn-primary min-h-14 px-4 text-[length:var(--fs-emphasis)]';

/** "Domaine X - Cuvée 2022", from what the label said. */
export function labelTitle(f: LabelFields): string {
  const head = f.name && f.name !== f.producer ? [f.producer, f.name].filter(Boolean).join(' - ') : f.producer || f.name || '';
  return f.vintage ? `${head} ${f.vintage}` : head;
}
