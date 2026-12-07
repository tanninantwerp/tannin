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
        className="hover:text-[var(--color-green-pale)]"
      >
        {title}
      </a>
    );
  });
}
