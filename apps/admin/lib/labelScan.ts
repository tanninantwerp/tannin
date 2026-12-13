/**
 * "Scan the label" for a new wine in Admin > Wine, at no cost.
 *
 * The phone takes a photo of the label, the browser shrinks it, and Cloudflare
 * Workers AI (the same free `AI` binding and Llama 4 Scout model as the tasting
 * note button, which can also read pictures) reads producer, wine, vintage,
 * colour, country and region off it. Nothing is saved: the fields are filled in
 * for staff to check, and the price is never on a label.
 */

import { BODIES, NOTE_MODEL } from './tastingNote';

export type Colour = 'sparkling' | 'white' | 'orange' | 'rose' | 'red' | 'sweet';
const COLOURS: Colour[] = ['sparkling', 'white', 'orange', 'rose', 'red', 'sweet'];

export interface LabelFields {
  producer?: string;
  name?: string;
  vintage?: string;
  colour?: Colour;
  country?: string;
  region?: string;
  /** Grape varieties as printed, comma separated, e.g. "Chardonnay, Savagnin". */
  grapes?: string;
  /** Back label only: what it says about how the wine tastes, in English. */
  tastingNote?: string;
}

export type LabelSide = 'front' | 'back';

export type LabelResult = { ok: true; fields: LabelFields } | { ok: false; error: string };

export const LABEL_MODEL = NOTE_MODEL;

/** Biggest photo the server takes (data URL length). Server actions stop at 1 MB, so the browser shrinks photos below this. */
export const MAX_IMAGE_CHARS = 900_000;

export function buildLabelMessages(image: string, side: LabelSide = 'front') {
  return [
    {
      role: 'system',
      content:
        'You read wine labels for the wine list of a wine bar. Reply with one JSON object only, no other text, with these keys: ' +
        '"producer" (the winery or domaine, e.g. "Domaine de la Tournelle"), ' +
        '"name" (the cuvée or wine name; if there is none, the appellation or grape as printed), ' +
        '"vintage" (the 4-digit year; "NV" only when the label itself says NV or non-vintage; otherwise ""), ' +
        '"colour" (one of sparkling, white, orange, rose, red, sweet; guess from the label and appellation, or ""), ' +
        '"country" (in English, e.g. France, Italy, Spain, Portugal, Germany, Austria, Greece; may be inferred from the appellation), ' +
        '"region" (the wine region in its usual English or local spelling, e.g. Jura, Loire, Burgundy, Rioja, Mosel, or ""), ' +
        '"grapes" (the grape varieties named on the label, comma separated, e.g. "Chardonnay, Savagnin", or "" when none are printed; do not guess). ' +
        'Copy names as printed, with accents, in normal capitalisation (not ALL CAPS). Use "" for anything you cannot read. Do not invent. ' +
        'If the picture is not a wine label, reply {"error":"not a label"}.' +
        (side === 'back'
          ? ' This is the BACK label: also add "note", a tasting note in English built only from what the label says about how the wine tastes. ' +
            `Order: first the body, one of ${BODIES.join(', ')}, written like "Medium-full body.", then the aromas, then the palate (taste, tannins, acidity, finish); at most 25 words after the body. ` +
            'Never repeat the wine name, producer, grape, colour, region, country or vintage; never start with "This wine". No marketing language, no serving or food advice. ' +
            'Use "" for note if the label says nothing about taste. Leave a key "" when the back label does not state it.'
          : ''),
    },
    {
      role: 'user',
      content: [
        { type: 'text', text: side === 'back' ? 'Read this back label of a wine bottle.' : 'Read this wine label.' },
        { type: 'image_url', image_url: { url: image } },
      ],
    },
  ];
}

/** ALL CAPS words become Title Case; mixed-case text stays as printed. */
function tidy(v: unknown, max = 120): string {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  let s = String(v).replace(/\s+/g, ' ').trim().slice(0, max);
  if (/^(unknown|n\/a|none|null|-)$/i.test(s)) return '';
  if (s.length > 3 && s === s.toUpperCase() && /[A-Z]/.test(s)) {
    s = s.toLowerCase().replace(/(^|[\s\-'’(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
    s = s.replace(/(?<=\s)(De|Du|Des|La|Le|Les|Di|Del|Della|Von|Van|Et|Y|E)(?=\s)/g, (w) => w.toLowerCase());
  }
  return s;
}

function colourOf(v: unknown): Colour | undefined {
  const s = String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  if (!s) return undefined;
  if ((COLOURS as string[]).includes(s)) return s as Colour;
  if (/sparkl|champagne|cremant|cava|petillant|pet.?nat|spumante|sekt|frizzante/.test(s)) return 'sparkling';
  if (/orange|skin|amber/.test(s)) return 'orange';
  if (/rose|rosado|rosato/.test(s)) return 'rose';
  if (/sweet|dessert|liquoreux|moelleux|port|sauternes/.test(s)) return 'sweet';
  if (/red|rouge|rosso|tinto|rot/.test(s)) return 'red';
  if (/white|blanc|bianco|blanco|weiss|branco/.test(s)) return 'white';
  return undefined;
}

/** The model's answer as form fields, or null when it read nothing useful. */
export function parseLabel(raw: string): LabelFields | null {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (j.error) return null;
  const said = String(j.vintage ?? '');
  const year = said.match(/\b(19|20)\d{2}\b/)?.[0] ?? (/^\s*(n\.?\s*v\.?|non[\s-]*vintage)\s*$/i.test(said) ? 'NV' : undefined);
  const f: LabelFields = {
    producer: tidy(j.producer) || undefined,
    name: tidy(j.name) || undefined,
    vintage: year,
    colour: colourOf(j.colour),
    country: tidy(j.country, 60) || undefined,
    region: tidy(j.region, 60) || undefined,
    grapes: tidy(j.grapes, 120) || undefined,
    tastingNote: tidy(j.note, 300) || undefined,
  };
  for (const k of Object.keys(f) as (keyof LabelFields)[]) if (f[k] === undefined) delete f[k];
  if (!f.producer && !f.name && !f.tastingNote) return null;
  return f;
}

interface AiBinding {
  run(model: string, input: unknown): Promise<unknown>;
}

function textOf(out: unknown): string {
  if (typeof out === 'string') return out;
  const r = (out as { response?: unknown })?.response;
  if (typeof r === 'string') return r;
  if (r && typeof r === 'object') return JSON.stringify(r);
  const c = (out as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : '';
}

export async function readLabel(image: string, deps: { ai?: AiBinding }, side: LabelSide = 'front'): Promise<LabelResult> {
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) return { ok: false, error: 'That file is not a photo.' };
  if (image.length > MAX_IMAGE_CHARS) return { ok: false, error: 'The photo is too large.' };
  if (!deps.ai) return { ok: false, error: 'Label scanning is not set up yet (Workers AI).' };
  try {
    const out = await deps.ai.run(LABEL_MODEL, { messages: buildLabelMessages(image, side), max_tokens: 260, temperature: 0.1 });
    const fields = parseLabel(textOf(out));
    if (!fields) return { ok: false, error: 'Could not read the label. Try a sharper photo, straight on, or type it in.' };
    return { ok: true, fields };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/neuron|4006|quota|limit/i.test(msg)) return { ok: false, error: 'The free AI allowance for today is used up. Try again tomorrow.' };
    return { ok: false, error: msg || 'Reading the label failed.' };
  }
}

interface Draft {
  producer: string;
  name: string;
  vintage: string;
  colour: string;
  country: string;
  region: string;
  /** Only on forms that have a Grapes field. */
  grapes?: string;
  tastingNote: string;
}

/**
 * The Add form with what a label said. The front label wins; a back label only
 * fills fields that are still empty (and the colour when no front was read),
 * so it never overwrites what the front or staff already put in. A tasting
 * note never overwrites one that is there.
 */
export function applyLabel<D extends Draft>(d: D, f: LabelFields, side: LabelSide, frontRead: boolean): D {
  const next = { ...d };
  const keys = ['producer', 'name', 'vintage', 'country', 'region'] as const;
  for (const k of keys) {
    const v = f[k];
    if (v && (side === 'front' || !d[k].trim())) next[k] = v;
  }
  if (f.grapes && d.grapes !== undefined && (side === 'front' || !d.grapes.trim())) next.grapes = f.grapes;
  if (f.colour && (side === 'front' || !frontRead)) next.colour = f.colour;
  if (f.tastingNote && !d.tastingNote.trim()) next.tastingNote = f.tastingNote;
  return next;
}
