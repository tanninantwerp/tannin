'use client';

import { useRef, useState } from 'react';
import { scanWineLabel } from '@/lib/actions/wine';
import { getDb } from '@/lib/supabase';
import { MAX_IMAGE_CHARS, type LabelFields, type LabelSide } from '@/lib/labelScan';

/** The photo as a JPEG data URL small enough for the server (labels read fine at ~1200px). */
export async function shrink(file: File): Promise<string> {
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

/** Small link under a camera button that opens the photo library instead. */
export function ChoosePhoto({ onClick, disabled, text = 'Choose a saved photo' }: { onClick: () => void; disabled?: boolean; text?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="mt-1 inline-flex min-h-11 items-center px-1 text-[length:var(--fs-label)] text-[var(--text-muted)] underline underline-offset-2 disabled:opacity-50"
    >
      {text}
    </button>
  );
}

const LABELS: Record<keyof LabelFields, string> = {
  producer: 'producer',
  name: 'wine',
  vintage: 'year',
  colour: 'colour',
  country: 'country',
  region: 'region',
  grapes: 'grapes',
  tastingNote: 'tasting note',
};

/**
 * "Scan the label": take or pick a photo of the front label, and if there is
 * one, the back label, and the Add form fills itself in. The front fills the
 * fields; the back only fills what is still empty, plus a tasting note when
 * the back label describes the taste. Staff check, then add the price.
 * Scan the label is the main (green) button and comes before the barcode in
 * the Add forms, as most bottles have no barcode (Sacha, 2026-12-19).
 * Both buttons open the camera straight away on phones and tablets (Sacha,
 * 2026-12-19); "Choose a saved photo" opens the photo library for the next side.
 */
export function ScanLabel({ onFill }: { onFill: (fields: LabelFields, side: LabelSide, frontRead: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const side = useRef<LabelSide>('front');
  const [busy, setBusy] = useState<LabelSide | null>(null);
  const [frontRead, setFrontRead] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function pick(s: LabelSide, fromLibrary = false) {
    side.current = s;
    (fromLibrary ? library : input).current?.click();
  }

  async function read(file: File | undefined) {
    if (!file) return;
    const s = side.current;
    setBusy(s);
    setMessage(null);
    try {
      const image = await shrink(file);
      const { data } = await getDb().auth.getSession();
      const r = await scanWineLabel(data.session?.access_token ?? '', image, s);
      if (r.ok) {
        onFill(r.fields, s, frontRead);
        if (s === 'front') setFrontRead(true);
        const got = (Object.keys(r.fields) as (keyof LabelFields)[]).map((k) => LABELS[k]);
        setMessage(
          s === 'front'
            ? `Filled in from the label: ${got.join(', ')}. Check them, then add the price.`
            : `Read the back label. It only fills fields that were still empty${r.fields.tastingNote ? ', such as the tasting note' : ''}. Check them, then add the price.`,
        );
      } else setMessage(r.error);
    } catch (e) {
      setMessage(e instanceof Error && e.message ? e.message : 'Reading the label failed.');
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
      if (library.current) library.current.value = '';
    }
  }

  return (
    <div>
      {/* `capture`: phones and tablets open the back camera at once; computers open the file picker. */}
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      <input ref={library} type="file" accept="image/*" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => pick('front')} disabled={busy !== null} className="btn btn-primary min-h-12 px-5 font-semibold">
          {busy === 'front' ? 'Reading the label…' : '📷 Scan the label'}
        </button>
        <button type="button" onClick={() => pick('back')} disabled={busy !== null} className="btn btn-quiet min-h-12 px-4">
          {busy === 'back' ? 'Reading the back…' : 'Add the back label'}
        </button>
      </div>
      <ChoosePhoto
        onClick={() => pick(frontRead ? 'back' : 'front', true)}
        disabled={busy !== null}
        text={frontRead ? 'Choose a saved photo of the back' : 'Choose a saved photo'}
      />
      {message && <p className="mt-2 text-sm opacity-80">{message}</p>}
    </div>
  );
}
