import {
  fetchBarList,
  fetchBarListUpdatedAt,
  fetchCurrentStory,
  fetchHoursExceptions,
  fetchMenu,
  fetchPageBySlug,
  fetchPublishedEvents,
  fetchPublishedPages,
  fetchPublishedSocialPosts,
  fetchServiceWindows,
  fetchShopHours,
  fetchSiteTexts,
  fetchWineCount,
  fetchWineSections,
  fetchWines,
} from '@tannin/supabase';
import { cachedRead } from '@/lib/read-cache';
import { getServerDb } from '@/lib/supabase-server';

/**
 * Every database read the public site makes while rendering a page, behind
 * `cachedRead` (see read-cache.ts for why). Pages and components call these
 * instead of the `@tannin/supabase` fetchers directly.
 *
 * How long each may be old:
 * - LISTS (wine, bar, food, events): three minutes (Sacha's choice, to save
 *   Supabase egress). A bottle or pour switched off during service shows on
 *   the site within three minutes.
 * - EDITS (texts, pages, posts, story): five minutes, but the admin's publish
 *   call to /api/revalidate clears them, so an edit shows on the next visit.
 * - HOURS: ten minutes, as before.
 */
const LISTS = 180;
const EDITS = 300;
const HOURS = 600;

export const wines = () => cachedRead('wines', LISTS, () => fetchWines(getServerDb()));
export const wineCount = () => cachedRead('wine-count', LISTS, () => fetchWineCount(getServerDb()));
export const wineSections = () => cachedRead('wine-sections', LISTS, () => fetchWineSections(getServerDb()));
export const barList = () => cachedRead('bar-list', LISTS, () => fetchBarList(getServerDb()));
export const barListUpdatedAt = () =>
  cachedRead('bar-list-updated-at', LISTS, () => fetchBarListUpdatedAt(getServerDb()));
export const menu = () => cachedRead('menu', LISTS, () => fetchMenu(getServerDb()));
export const publishedEvents = () => cachedRead('events', LISTS, () => fetchPublishedEvents(getServerDb()));

export const socialPosts = () => cachedRead('social-posts', EDITS, () => fetchPublishedSocialPosts(getServerDb()));
export const currentStory = () => cachedRead('current-story', EDITS, () => fetchCurrentStory(getServerDb()));
export const siteTexts = () => cachedRead('site-texts', EDITS, () => fetchSiteTexts(getServerDb()));
export const publishedPages = () => cachedRead('pages', EDITS, () => fetchPublishedPages(getServerDb()));
export const pageBySlug = (slug: string) =>
  cachedRead(`page:${slug}`, EDITS, () => fetchPageBySlug(getServerDb(), slug));

export const serviceWindows = () => cachedRead('service-windows', HOURS, () => fetchServiceWindows(getServerDb()));
export const hoursExceptions = (from: string) =>
  cachedRead(`hours-exceptions:${from}`, HOURS, () => fetchHoursExceptions(getServerDb(), from));

/** CE-LLAR's own week and one-off days (migration 0073), same life as the bar's hours. */
export const shopHours = () => cachedRead('shop-hours', HOURS, () => fetchShopHours(getServerDb()));
export const shopHoursExceptions = (from: string) =>
  cachedRead(`shop-hours-exceptions:${from}`, HOURS, () => fetchHoursExceptions(getServerDb(), from, 'shop'));
