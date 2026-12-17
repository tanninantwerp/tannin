import { getLocale } from 'next-intl/server';
import type { SitePage } from '@tannin/supabase';
import { routing } from '@/i18n/routing';
import { publishedPages as readPublishedPages } from '@/lib/public-data';

/** Published pages from Admin > Pages, through the read cache. Empty if the read fails. */
export async function publishedPages(): Promise<SitePage[]> {
  try {
    return await readPublishedPages();
  } catch {
    return [];
  }
}

/**
 * The footer's text links. On a phone each line is a 44px tap target (13px above
 * and below 18px of text, no gap between them); from sm up they keep the tight
 * 8px rhythm, where a mouse does not need the room. self-start keeps the phone
 * tap area to the words, not the whole width of the column.
 */
export const FOOTER_LINK =
  'self-start py-[13px] hover:text-[var(--color-green-pale)] sm:self-auto sm:py-0';

/** Links in the footer to the pages staff switched "In the footer" on for. */
export async function FooterPages() {
  const [locale, pages] = await Promise.all([getLocale(), publishedPages()]);
  const shown = pages.filter((p) => p.inFooter);
  return shown.map((p) => {
    const title = p.title[locale as 'en'] || p.title.en || p.slug;
    return (
      <a
        key={p.id}
        href={locale === routing.defaultLocale ? `/${p.slug}` : `/${locale}/${p.slug}`}
        className={FOOTER_LINK}
      >
        {title}
      </a>
    );
  });
}
