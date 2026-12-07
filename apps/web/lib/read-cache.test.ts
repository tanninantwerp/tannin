import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedRead, clearReadCache, resetReadCacheForTests } from './read-cache';

/**
 * The read cache is what keeps the public site from re-reading the wine list
 * on every page view (Supabase egress, see read-cache.ts). These pin the three
 * promises it makes: a fresh value is reused, a failure is not, and a clear
 * from the admin's publish call is seen at once.
 */

/** A stand-in for `caches.default`, as a Worker has it. */
function fakeEdge() {
  const store = new Map<string, string>();
  return {
    store,
    cache: {
      async match(url: string) {
        const body = store.get(url);
        return body === undefined ? undefined : new Response(body);
      },
      async put(url: string, res: Response) {
        store.set(url, await res.text());
      },
    },
  };
}

beforeEach(() => {
  resetReadCacheForTests();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('cachedRead', () => {
  it('reads once and reuses the value until the TTL runs out', async () => {
    const read = vi.fn(async () => ['wine']);
    expect(await cachedRead('wines', 60, read)).toEqual(['wine']);
    expect(await cachedRead('wines', 60, read)).toEqual(['wine']);
    expect(read).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(61_000);
    await cachedRead('wines', 60, read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('folds reads that arrive together into one', async () => {
    let release!: (v: string[]) => void;
    const read = vi.fn(() => new Promise<string[]>((r) => (release = r)));
    const a = cachedRead('wines', 60, read);
    const b = cachedRead('wines', 60, read);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    release(['wine']);
    expect(await a).toEqual(['wine']);
    expect(await b).toEqual(['wine']);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failure, so the next visit tries again', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(['wine']);
    await expect(cachedRead('wines', 60, read)).rejects.toThrow('down');
    expect(await cachedRead('wines', 60, read)).toEqual(['wine']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps keys apart', async () => {
    expect(await cachedRead('a', 60, async () => 1)).toBe(1);
    expect(await cachedRead('b', 60, async () => 2)).toBe(2);
  });

  it('reads again straight after a clear', async () => {
    const read = vi.fn(async () => 'text');
    await cachedRead('site-texts', 300, read);
    await clearReadCache();
    await cachedRead('site-texts', 300, read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('shares values between isolates through the Cloudflare cache', async () => {
    const edge = fakeEdge();
    vi.stubGlobal('caches', { default: edge.cache });

    const read = vi.fn(async () => ['wine']);
    await cachedRead('wines', 60, read);
    // A second isolate: same data centre cache, empty memory.
    resetReadCacheForTests();
    expect(await cachedRead('wines', 60, read)).toEqual(['wine']);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('lets another isolate see a clear within ten seconds', async () => {
    const edge = fakeEdge();
    vi.stubGlobal('caches', { default: edge.cache });

    const read = vi.fn(async () => 'text');
    await cachedRead('site-texts', 300, read);
    // The admin's publish call lands on some other isolate.
    const before = new Map(edge.store);
    await clearReadCache();
    const generation = [...edge.store.entries()].find(([k]) => k.endsWith('/generation'));
    resetReadCacheForTests();
    for (const [k, v] of before) edge.store.set(k, v);
    if (generation) edge.store.set(generation[0], generation[1]);

    await cachedRead('site-texts', 300, read);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
