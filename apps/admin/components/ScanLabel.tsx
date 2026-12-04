'use client';

import { useRef, useState } from 'react';
import { scanWineLabel } from '@/app/wine/actions';
import { getDb } from '@/lib/supabase';
import { MAX_IMAGE_CHARS, type LabelFields } from '@/lib/labelScan';

/** The photo as a JPEG data URL small enough for the server (labels read fine at ~1200px). */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(async () => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  });
  for (const [side, quality] of [[1280, 0.82], [1024, 0.75], [800, 0.7]] as const) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length < MAX_IMAGE_CHARS) return url;
  }
  throw new Error('The photo is too large.');
}

const LABELS: Record<keyof LabelFields, string> = {
  producer: 'producer',
  name: 'wine',
  vintage: 'year',
  colour: 'colour',
  country: 'country',
  region: 'region',
};

/**
 * "Scan the label": take or pick a photo of the label and the Add form fills
 * itself in. Staff check the fields and add the price before saving.
 */
export function ScanLabel({ onFill }: { onFill: (fields: LabelFields) => void }) {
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
      const r = await scanWineLabel(data.session?.access_token ?? '', image);
      if (r.ok) {
        onFill(r.fields);
        const got = (Object.keys(r.fields) as (keyof LabelFields)[]).map((k) => LABELS[k]);
        setMessage(`Filled in from the label: ${got.join(', ')}. Check them, then add the price.`);
      } else setMessage(r.error);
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
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className="btn btn-quiet min-h-11 px-4">
        {busy ? 'Reading the label…' : 'Scan the label'}
      </button>
      {message && <p className="mt-2 text-sm opacity-80">{message}</p>}
    </div>
  );
}
