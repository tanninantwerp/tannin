'use server';

import { createClient } from '@supabase/supabase-js';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { SUPABASE_ANON_KEY } from '@/lib/supabase-keys';
import { suggestNote, type NoteResult, type WineForNote } from '@/lib/tastingNote';
import { readLabel, type LabelResult, type LabelSide } from '@/lib/labelScan';

/** True when the caller's own sign-in may edit the wine list. */
async function canEditWine(accessToken: string): Promise<boolean> {
  if (!accessToken) return false;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data, error } = await db.rpc('has_perm', { p: 'drinks' });
  return !error && data === true;
}

/**
 * A draft tasting note for one bottle, found on the web and written by AI.
 * Nothing is saved here: staff read it and choose to use it. The sign-in is
 * checked so the free search allowance cannot be spent by anyone who finds
 * this endpoint.
 */
export async function suggestTastingNote(accessToken: string, wine: WineForNote): Promise<NoteResult> {
  if (!(await canEditWine(accessToken))) return { ok: false, error: 'Not allowed: this needs the drinks permission.' };
  let ai: { run(model: string, input: unknown): Promise<unknown> } | undefined;
  try {
    ai = (getCloudflareContext().env as { AI?: typeof ai }).AI;
  } catch {
    ai = undefined; // `next dev` without the Cloudflare dev shim
  }
  return suggestNote(
    {
      producer: String(wine.producer ?? '').slice(0, 200),
      name: String(wine.name ?? '').slice(0, 200),
      vintage: wine.vintage ? String(wine.vintage).slice(0, 10) : null,
      colour: wine.colour ? String(wine.colour).slice(0, 20) : null,
      country: wine.country ? String(wine.country).slice(0, 80) : null,
      region: wine.region ? String(wine.region).slice(0, 80) : null,
    },
    { tavilyKey: process.env.TAVILY_API_KEY, ai },
  );
}

/**
 * Producer, wine, vintage, colour, country and region read off a label photo
 * by Workers AI, for the Add form. Nothing is saved here.
 */
export async function scanWineLabel(accessToken: string, image: string, side: LabelSide = 'front'): Promise<LabelResult> {
  if (!(await canEditWine(accessToken))) return { ok: false, error: 'Not allowed: this needs the drinks permission.' };
  let ai: { run(model: string, input: unknown): Promise<unknown> } | undefined;
  try {
    ai = (getCloudflareContext().env as { AI?: typeof ai }).AI;
  } catch {
    ai = undefined;
  }
  return readLabel(String(image ?? ''), { ai }, side === 'back' ? 'back' : 'front');
}
