/**
 * A short cache in front of the public site's database reads.
 *
 * Why this exists: until 2026-12-07 the site ran through OpenNext with no
 * incremental cache (a dummy), so `export const revalidate = 30` cached
 * nothing and every page view, link prefetch and bot hit re-read the wine
 * list, the bar list, the texts and the hours from Supabase. The shared page
 * cache in open-next.config.ts now serves most visits without rendering; this
 * read cache still folds together the reads of the renders that do happen. Since 2026-11-30 Supabase counts that Worker traffic as
 * egress, and the free plan has 5 GB of it (their mail of 2026-12-04, limit
 * enforced again from 2027-01-02).
 *
 * Two layers, both free and needing no new Cloudflare resource:
 * - memory in the Worker isolate, which also folds together the reads that
 *   arrive at the same moment (a home page visit prefetches seven other pages);
 * - the Cloudflare Cache API (`caches.default`), shared by every isolate in a
 *   data centre. It does nothing on workers.dev or in `next build`, which is
 *   fine: the memory layer still works there.
 *
 * A failed read is never cached, so the callers' own fallbacks still apply.
 * `clearReadCache()` (called by /api/revalidate when the admin saves texts,
 * pages or posts) moves every key to a new generation, so the next visit reads
 * fresh data instead of waiting out the TTL.
 */

type Entry = { at: number; value: unknown };

const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

/** Cache API keys must be URLs; this path is never served to anybody. */
const ORIGIN = 'https://ta-nnin.be/__read-cache/';
const GENERATION_URL = `${ORIGIN}generation`;
/** How long an isolate trusts the generation it last saw. */
const GENERATION_TTL_MS = 10_000;

let generation: { value: string; at: number } | null = null;

function edgeCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches;
    return c?.default ?? null;
  } catch {
    return null;
  }
}

async function currentGeneration(now: number): Promise<string> {
  if (generation && now - generation.at < GENERATION_TTL_MS) return generation.value;
  let value = generation?.value ?? '0';
  const edge = edgeCache();
  if (edge) {
    try {
      const res = await edge.match(GENERATION_URL);
      if (res) value = await res.text();
    } catch {
      // Keep the last one we knew.
    }
  }
  if (generation && generation.value !== value) memory.clear();
  generation = { value, at: now };
  return value;
}

export async function cachedRead<T>(key: string, ttlSeconds: number, read: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const gen = await currentGeneration(now);
  const fullKey = `${gen}/${key}`;
  const ttlMs = ttlSeconds * 1000;

  const hit = memory.get(fullKey);
  if (hit && now - hit.at < ttlMs) return hit.value as T;

  const pending = inflight.get(fullKey);
  if (pending) return pending as Promise<T>;

  const job = (async () => {
    const edge = edgeCache();
    const url = `${ORIGIN}${encodeURIComponent(fullKey)}`;
    if (edge) {
      try {
        const res = await edge.match(url);
        if (res) {
          const stored = (await res.json()) as Entry;
          if (Date.now() - stored.at < ttlMs) {
            memory.set(fullKey, stored);
            return stored.value as T;
          }
        }
      } catch {
        // A broken cache entry is just a miss.
      }
    }

    const value = await read();
    const entry: Entry = { at: Date.now(), value };
    memory.set(fullKey, entry);
    if (edge) {
      try {
        await edge.put(
          url,
          new Response(JSON.stringify(entry), {
            headers: { 'content-type': 'application/json', 'cache-control': `max-age=${ttlSeconds}` },
          }),
        );
      } catch {
        // Memory still has it.
      }
    }
    return value;
  })();

  inflight.set(fullKey, job);
  try {
    return await job;
  } finally {
    inflight.delete(fullKey);
  }
}

/** Drop everything: this isolate's memory now, every other isolate within ten seconds. */
export async function clearReadCache(): Promise<void> {
  const value = String(Date.now());
  memory.clear();
  generation = { value, at: Date.now() };
  const edge = edgeCache();
  if (!edge) return;
  try {
    await edge.put(
      GENERATION_URL,
      new Response(value, { headers: { 'cache-control': 'max-age=31536000' } }),
    );
  } catch {
    // Entries still expire on their own TTL.
  }
}

/** For tests. */
export function resetReadCacheForTests(): void {
  memory.clear();
  inflight.clear();
  generation = null;
}
