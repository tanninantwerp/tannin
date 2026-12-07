import { SERVICE_WINDOWS, toISODate } from '@tannin/core';
import type { ServiceWindow } from '@tannin/core';
import type { HoursException } from '@tannin/supabase';
import { hoursExceptions, serviceWindows } from '@/lib/public-data';

/**
 * The live opening hours for server rendering - the hours block on the site and
 * the search-result schema.
 *
 * Read through the site's read cache (lib/read-cache.ts) with a ten-minute
 * life, so a change staff make in the admin shows up within minutes without a
 * deploy, and the picker (which reads the hours live) is never more than that
 * ahead of what the page advertises.
 *
 * Falls back to the built-in week if the read fails, so the site never renders
 * without hours.
 */
export async function openingHours(): Promise<readonly ServiceWindow[]> {
  try {
    return await serviceWindows();
  } catch {
    return SERVICE_WINDOWS;
  }
}

/**
 * The one-off exceptions to those hours - closed days and special nights - from
 * today on, for the hours block on the site. Same ten-minute life, keyed by the
 * day so a passed exception drops off without a deploy. Empty on failure, so
 * the hours block simply shows the regular week.
 */
export async function upcomingHoursExceptions(): Promise<HoursException[]> {
  try {
    return await hoursExceptions(toISODate(new Date()));
  } catch {
    return [];
  }
}
