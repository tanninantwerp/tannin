/**
 * "Suggest a tasting note" for Admin > Wine, at no cost:
 *
 * 1. Tavily (tavily.com, free plan: 1,000 searches a month, no card) looks the
 *    bottle up on the web: producer, wine and vintage.
 * 2. Cloudflare Workers AI (the `AI` binding on this Worker, 10,000 free
 *    neurons a day, about 90 per note) writes a short note from what it found.
 *
 * Gemini's free tier was the first idea but its terms forbid it for anything
 * people in the EU use. The note is only a draft: staff read it, then choose to
 * use it. Without TAVILY_API_KEY or the AI binding the button says it is not set
 * up, and everything else works.
 */

export interface WineForNote {
  producer: string;
  name: string;
  vintage?: number | string | null;
  colour?: string | null;
  country?: string | null;
  region?: string | null;
  /** A list, or the Add form's typed text ("Chardonnay, Savagnin"). */
  grapes?: readonly string[] | string | null;
}

/**
 * How the note is written: one or two sentences for the wine list, or three
 * short lines (body, nose, palate) for Taste, shown as bullet points (Sacha,
 * 2026-12-17).
 */
export type NoteFormat = 'sentence' | 'bullets';

export interface Source {
  title: string;
  url: string;
  content: string;
}

export type NoteResult = { ok: true; note: string } | { ok: false; error: string };

/** Llama 4 Scout: good English, cheap in neurons, no reasoning tokens to pay for. */
export const NOTE_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';

/** The body scale Tannin uses (Sacha, 2026-12-04). Every suggested note starts with one. */
export const BODIES = ['Light', 'Medium-light', 'Medium', 'Medium-full', 'Full'] as const;

/** What the model writes when the sources are about some other wine. */
const NOTHING = 'NOT_FOUND';

/** Grapes as a clean list, from a list or from typed text, at most ten. */
export function grapesOf(raw: WineForNote['grapes']): string[] {
  const list = typeof raw === 'string' ? raw.split(/[,;/]/) : [...(raw ?? [])];
  return list
    .map((g) => String(g).trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 10);
}

/** The colour as a word for the search and the prompt: 'rose' -> 'rosé'. Empty when unknown. */
export function colourWord(colour: string | null | undefined): string {
  const c = (colour ?? '').trim().toLowerCase();
  return c === 'rose' ? 'rosé' : c;
}

/**
 * The colour is in the search (Sacha, 2026-12-17: a white got a note of
 * cherry). Without it the search often found the same producer's red, and the
 * model described that one.
 */
export function searchQuery(w: WineForNote): string {
  const vintage = String(w.vintage ?? '').trim();
  const colour = colourWord(w.colour);
  return [w.producer.trim(), w.name.trim(), vintage, colour && `${colour} wine`, colour ? 'tasting notes' : 'wine tasting notes']
    .filter(Boolean)
    .join(' ');
}

export function describeWine(w: WineForNote): string {
  const vintage = String(w.vintage ?? '').trim();
  const where = [w.region, w.country].map((s) => (s ?? '').trim()).filter(Boolean).join(', ');
  const grapes = grapesOf(w.grapes).join(', ');
  const colour = colourWord(w.colour);
  return [
    `${w.producer.trim()} '${w.name.trim()}'`,
    vintage && `vintage ${vintage}`,
    colour && `${colour} wine`,
    grapes && `made from ${grapes}`,
    where && `from ${where}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Fruit a white, orange or white sparkling wine cannot taste of. */
const RED_ONLY =
  /\b(black ?cherr(?:y|ies)|cherr(?:y|ies)|black ?currants?|cassis|blackberr(?:y|ies)|plums?|damsons?|prunes?|mulberr(?:y|ies)|raspberr(?:y|ies)|strawberr(?:y|ies)|red (?:fruits?|berr(?:y|ies))|dark (?:fruits?|berr(?:y|ies))|black (?:fruits?|berr(?:y|ies)))\b/gi;

/** A sparkling wine whose name says it is rosé or red, so red fruit is fine. */
const PINK_OR_RED = /(^|[^a-z])(ros[eé]|rosato|rosado|rouge|rosso|tinto|lambrusco|red)(?![a-z])/i;

/**
 * Words in the note that cannot be right for this wine's colour, for example
 * cherry on a white. Empty when it fits, and for red, rosé and sweet wines,
 * where red fruit can belong.
 */
export function colourClash(note: string, w: Pick<WineForNote, 'colour' | 'name' | 'producer'>): string[] {
  const c = (w.colour ?? '').trim().toLowerCase();
  const whiteLike = c === 'white' || c === 'orange' || (c === 'sparkling' && !PINK_OR_RED.test(`${w.name} ${w.producer}`));
  if (!whiteLike) return [];
  return [...new Set((note.match(RED_ONLY) ?? []).map((m) => m.toLowerCase()))];
}

export function buildMessages(w: WineForNote, sources: Source[], format: NoteFormat = 'sentence') {
  const text = sources
    .map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n${s.content.slice(0, 1500)}`)
    .join('\n\n');
  return [
    {
      role: 'system',
      content:
        (format === 'bullets'
          ? 'You write tasting notes that bar staff read to a guest. Write in English. ' +
            `Reply with exactly three lines and nothing else: "Body: " and one of ${BODIES.join(', ')}; "Nose: " and the aromas; "Palate: " and the taste, tannins, acidity and finish. At most 12 words after each label. ` +
            'Plain words a guest understands. '
          : 'You write tasting notes for the wine list of a wine bar. Write in English, one or two short sentences, at most 25 words. ' +
            'Always in this order: first the body, then the aromas (nose), then the palate (taste, tannins, acidity, finish). Plain words a guest understands. ' +
            `Start with the body, one of: ${BODIES.join(', ')}, written as for example "Medium-full body." (this does not count toward the 25 words). `) +
        colourRule(w) +
        'Use only facts found in the sources about this exact wine (same producer and cuvée; a nearby vintage is fine). ' +
        'Never repeat what the wine list already shows: no wine name, producer, grape, colour, region, country or vintage, and never start with "This wine" or "This Zinfandel". ' +
        `Do not mention scores, prices, critics or websites. No marketing language, no quotation marks${format === 'bullets' ? '' : ', no bullet points'}. ` +
        `If the sources say nothing about how this wine tastes, reply with exactly ${NOTHING}.`,
    },
    { role: 'user', content: `Wine: ${describeWine(w)}\n\nSources:\n${text}\n\nTasting note:` },
  ];
}

/** The colour the note must fit, said plainly, so a source about another cuvée is left out. */
function colourRule(w: WineForNote): string {
  const colour = colourWord(w.colour);
  if (!colour) return '';
  const white = colourClash('cherry', w).length > 0;
  return (
    `This is a ${colour} wine: describe it only as a ${colour} wine. ` +
    'If a source describes a wine of another colour from the same producer, ignore that source. ' +
    (white ? 'Never use red or dark fruit (cherry, plum, blackcurrant, blackberry, raspberry, strawberry) for it. ' : '')
  );
}

/**
 * The three Taste lines as "Body: ...\nNose: ...\nPalate: ...", or null when
 * the model found nothing or did not keep to the lines.
 */
export function cleanBullets(raw: string): string | null {
  if (!raw.trim() || raw.includes(NOTHING)) return null;
  const lines: string[] = [];
  for (const label of ['Body', 'Nose', 'Palate'] as const) {
    const m = raw.match(new RegExp(`(?:^|\\n)\\s*[-*•]?\\s*\\**${label}\\**\\s*:\\s*(.+)`, 'i'));
    const text = m?.[1]?.replace(/\*\*/g, '').replace(/^["'“”]+|["'“”]+$/g, '').trim().replace(/\.$/, '');
    if (text) lines.push(`${label}: ${text.charAt(0).toUpperCase()}${text.slice(1)}`);
  }
  return lines.length >= 2 ? lines.join('\n') : null;
}

/** The model's text as one clean paragraph, or null when it found nothing. */
export function cleanNote(raw: string): string | null {
  const note = raw
    .replace(/^\s*(tasting note:)\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();
  if (!note || note.includes(NOTHING)) return null;
  return tidyBody(note.replace(/(^|\.\s+)This [^,.]{1,40}? (?:offers|shows|has|is|opens|delivers|displays|presents|features) (?:with |a |an )?/i, (_, lead: string) => lead).replace(/(^|\.\s+)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()));
}

/** "medium full-bodied, ..." -> "Medium-full body. ...", so every note reads the same way. */
function tidyBody(note: string): string {
  const m = note.match(/^(medium[\s-]+light|medium[\s-]+full|medium|light|full)[\s-]*(?:body|bodied)?\s*[.,:;-]?\s*/i);
  if (!m) return note;
  const word = m[1]!.toLowerCase().replace(/\s+|-+/g, '-');
  const body = BODIES.find((b) => b.toLowerCase() === word)!;
  const rest = note.slice(m[0].length);
  return rest ? `${body} body. ${rest.charAt(0).toUpperCase()}${rest.slice(1)}` : `${body} body.`;
}

async function search(w: WineForNote, key: string): Promise<Source[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    // "basic" costs 1 credit; "advanced" would cost 2.
    body: JSON.stringify({ query: searchQuery(w), search_depth: 'basic', max_results: 6, include_answer: false }),
  });
  if (res.status === 401 || res.status === 403) throw new Error('The web search key is not valid.');
  if (res.status === 429 || res.status === 432 || res.status === 433) throw new Error('The free web searches for this month are used up.');
  if (!res.ok) throw new Error(`The web search failed (${res.status}).`);
  const json = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
  return (json.results ?? [])
    .filter((r) => r.url && r.content)
    .map((r) => ({ title: r.title ?? r.url!, url: r.url!, content: r.content! }));
}

interface AiBinding {
  run(model: string, input: unknown): Promise<unknown>;
}

function textOf(out: unknown): string {
  if (typeof out === 'string') return out;
  const r = (out as { response?: unknown })?.response;
  if (typeof r === 'string') return r;
  const c = (out as { choices?: { message?: { content?: string } }[] })?.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : '';
}

export async function suggestNote(
  w: WineForNote,
  deps: { tavilyKey?: string; ai?: AiBinding },
  format: NoteFormat = 'sentence',
): Promise<NoteResult> {
  if (!w.producer?.trim() || !w.name?.trim()) return { ok: false, error: 'Fill in the producer and the wine first.' };
  if (!deps.tavilyKey) return { ok: false, error: 'Tasting note suggestions are not set up yet (TAVILY_API_KEY).' };
  if (!deps.ai) return { ok: false, error: 'Tasting note suggestions are not set up yet (Workers AI).' };
  try {
    const sources = await search(w, deps.tavilyKey);
    if (!sources.length) return { ok: false, error: 'Nothing found on the web for this wine.' };
    const messages = buildMessages(w, sources, format);
    const clean = format === 'bullets' ? cleanBullets : cleanNote;
    const maxTokens = format === 'bullets' ? 110 : 80;
    const first = textOf(await deps.ai.run(NOTE_MODEL, { messages, max_tokens: maxTokens, temperature: 0.3 }));
    let note = clean(first);
    if (!note) return { ok: false, error: 'No tasting note found on the web for this wine. Write one yourself.' };
    // A note that does not fit the colour (cherry on a white) gets one more try,
    // told what was wrong; if it is still wrong it is not shown at all.
    let clash = colourClash(note, w);
    if (clash.length) {
      const again = textOf(
        await deps.ai.run(NOTE_MODEL, {
          messages: [
            ...messages,
            { role: 'assistant', content: first },
            {
              role: 'user',
              content: `That mentions ${clash.join(', ')}, which a ${colourWord(w.colour)} wine cannot taste of: you described another wine. Write it again from what the sources say about this ${colourWord(w.colour)} wine only, or reply with exactly ${NOTHING}.`,
            },
          ],
          max_tokens: maxTokens,
          temperature: 0.2,
        }),
      );
      note = clean(again);
      clash = note ? colourClash(note, w) : [];
      if (!note || clash.length) {
        return {
          ok: false,
          error: `The web pages found were about another wine (the note said ${(clash.length ? clash : colourClash(clean(first) ?? '', w)).join(', ')} for a ${colourWord(w.colour)} wine). Write one yourself.`,
        };
      }
    }
    return { ok: true, note };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/neuron|4006|quota|limit/i.test(msg)) return { ok: false, error: 'The free AI allowance for today is used up. Try again tomorrow.' };
    return { ok: false, error: msg || 'The suggestion failed.' };
  }
}

/**
 * A note as bullet points: the AI note comes as lines (Body, Nose, Palate); a
 * note from the wine list is split into its sentences.
 */
export function noteLines(text: string): string[] {
  const t = text.trim();
  const parts = t.includes('\n') ? t.split(/\n+/) : t.split(/(?<=[.!?])\s+(?=[A-Z])/);
  return parts.map((p) => p.trim()).filter(Boolean);
}
