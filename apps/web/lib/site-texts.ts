import type { L10nText } from '@tannin/supabase';
import { siteTexts } from '@/lib/public-data';

/** Tag the admin's "publish" call drops, so an edit shows on the next visit. */
export const CONTENT_TAG = 'site-content';

/**
 * The text edits made in Admin > Texts.
 *
 * Read through the site's read cache (lib/read-cache.ts), which the admin's
 * publish call clears. If the read fails the site shows the wording in the
 * code rather than failing to render.
 */
export async function siteTextEdits(): Promise<Record<string, L10nText>> {
  try {
    return await siteTexts();
  } catch {
    return {};
  }
}
