import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SiteNav } from '@/components/SiteNav';
import { WineList } from '@/components/WineList';
import { SiteFooter } from '@/components/SiteFooter';
import { alternatesFor } from '@/lib/metadata';
import { barList, wineCount, wineSections, wines } from '@/lib/public-data';
import { routing, type Locale } from '@/i18n/routing';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

// Tawat turns a bottle on and off from the cellar itself - the site should
// catch up within the shift, same as the food and bar lists.
export const revalidate = 30;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  // Only the number: a head count, not the whole list.
  const count = await wineCount();
  const title = t('wineTitle');
  const description = t('wineDescription', { count });
  const alternates = alternatesFor('/wine', locale as Locale);

  return {
    title,
    description,
    alternates,
    openGraph: { title, description, url: alternates.canonical },
  };
}

/** The cellar, on a URL you can send to someone. */
export default async function WinePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [list, sections, glass] = await Promise.all([
    wines(),
    wineSections(),
    // Only the wine sections of the bar list: the By the glass tab. Beers,
    // cocktails and the rest stay on /drinks. A failure just empties the tab.
    barList()
      .then((list) => list.filter((s) => s.isWine))
      .catch(() => []),
  ]);

  return (
    <>
      <SiteNav />
      <main>
        <WineList wines={list} sections={sections} glass={glass} locale={locale} />
      </main>
      <SiteFooter />
    </>
  );
}
