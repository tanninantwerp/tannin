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
}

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

export function searchQuery(w: WineForNote): string {
  const vintage = String(w.vintage ?? '').trim();
  return [w.producer.trim(), w.name.trim(), vintage, 'wine tasting notes'].filter(Boolean).join(' ');
}

export function describeWine(w: WineForNote): string {
  const vintage = String(w.vintage ?? '').trim();
  const where = [w.region, w.country].map((s) => (s ?? '').trim()).filter(Boolean).join(', ');
  return [`${w.producer.trim()} '${w.name.trim()}'`, vintage && `vintage ${vintage}`, w.colour && `${w.colour} wine`, where && `from ${where}`]
    .filter(Boolean)
    .join(', ');
}

export function buildMessages(w: WineForNote, sources: Source[]) {
  const text = sources
    .map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n${s.content.slice(0, 1500)}`)
    .join('\n\n');
  return [
    {
      role: 'system',
      content:
        'You write tasting notes for the wine list of a wine bar. Write in English, one or two short sentences, at most 25 words. ' +
        'Always in this order: first the body, then the aromas (nose), then the palate (taste, tannins, acidity, finish). Plain words a guest understands. ' +
        `Start with the body, one of: ${BODIES.join(', ')}, written as for example "Medium-full body." (this does not count toward the 25 words). ` +
        'Use only facts found in the sources about this exact wine (same producer and cuvée; a nearby vintage is fine). ' +
        'Never repeat what the wine list already shows: no wine name, producer, grape, colour, region, country or vintage, and never start with "This wine" or "This Zinfandel". ' +
        'Do not mention scores, prices, critics or websites. No marketing language, no quotation marks, no bullet points. ' +
        `If the sources say nothing about how this wine tastes, reply with exactly ${NOTHING}.`,
    },
    { role: 'user', content: `Wine: ${describeWine(w)}\n\nSources:\n${text}\n\nTasting note:` },
  ];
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

export async function suggestNote(w: WineForNote, deps: { tavilyKey?: string; ai?: AiBinding }): Promise<NoteResult> {
  if (!w.producer?.trim() || !w.name?.trim()) return { ok: false, error: 'Fill in the producer and the wine first.' };
  if (!deps.tavilyKey) return { ok: false, error: 'Tasting note suggestions are not set up yet (TAVILY_API_KEY).' };
  if (!deps.ai) return { ok: false, error: 'Tasting note suggestions are not set up yet (Workers AI).' };
  try {
    const sources = await search(w, deps.tavilyKey);
    if (!sources.length) return { ok: false, error: 'Nothing found on the web for this wine.' };
    const out = await deps.ai.run(NOTE_MODEL, { messages: buildMessages(w, sources), max_tokens: 80, temperature: 0.3 });
    const note = cleanNote(textOf(out));
    if (!note) return { ok: false, error: 'No tasting note found on the web for this wine. Write one yourself.' };
    return { ok: true, note };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/neuron|4006|quota|limit/i.test(msg)) return { ok: false, error: 'The free AI allowance for today is used up. Try again tomorrow.' };
    return { ok: false, error: msg || 'The suggestion failed.' };
  }
}
