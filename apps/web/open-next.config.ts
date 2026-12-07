import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';
import { withRegionalCache } from '@opennextjs/cloudflare/overrides/incremental-cache/regional-cache';
import doQueue from '@opennextjs/cloudflare/overrides/queue/do-queue';
import doShardedTagCache from '@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache';

/**
 * The shared page cache for the public site (Sacha asked for it on 2026-12-07,
 * to cut Supabase egress further after PR 74).
 *
 * Before this, open-next.config.ts was the bare default, whose incremental
 * cache is a dummy: `export const revalidate = 30` cached nothing, so every
 * page view rendered the page again. Now:
 * - incrementalCache: rendered pages are kept in the R2 bucket
 *   `tannin-web-cache` (created by the deploy if missing), with a copy in each
 *   data centre's Cache API in front of it. A visit is served from there.
 * - queue: when a page is older than its `revalidate`, one Durable Object
 *   renders it again in the background, once, for the whole world. So the
 *   database is read by that one render, not by every visit in every city.
 * - tagCache: makes the admin's call to /api/revalidate (texts, pages,
 *   social posts) clear the cached pages everywhere at once.
 *
 * All of it fits in the Workers Paid plan the account is on (R2 free tier,
 * Durable Objects included requests). See wrangler.jsonc for the bindings.
 */
export default defineCloudflareConfig({
  incrementalCache: withRegionalCache(r2IncrementalCache, { mode: 'long-lived' }),
  queue: doQueue,
  tagCache: doShardedTagCache({ baseShardSize: 2, regionalCache: true, regionalCacheTtlSec: 5 }),
});
