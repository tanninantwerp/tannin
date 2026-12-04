'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { BookCta } from './BookCta';
import { GiftCta } from './GiftCta';
import { NavLinks } from './NavLinks';
import { MENU_HREFS, NAV_LINKS, ZENCHEF_BOOK, type BookTarget } from './nav-links';

/**
 * The site menu, the same three rows on the home page and every other page:
 * the lists (wine, drinks, food) as buttons, then the two things to act on
 * (gift vouchers, booking), then the rest as plain links spread across the
 * same width, so they sit under the two buttons above them.
 *
 * On a phone each row fills the width; from `sm` up the rows size to their
 * buttons and the links spread across the widest row.
 */
export function MainNav({ book = ZENCHEF_BOOK }: { book?: BookTarget } = {}) {
  const t = useTranslations();
  const pathname = usePathname();
  const button =
    'flex min-h-11 items-center justify-center border px-2 py-2 text-center leading-snug tracking-[0.12em] sm:px-5 sm:tracking-[0.2em]';

  return (
    <nav className="flex w-full flex-col gap-4 text-[0.72rem] uppercase tracking-[0.2em] sm:w-fit">
      <div className="grid grid-cols-3 gap-2 sm:flex sm:gap-3">
        {MENU_HREFS.map((href) => {
          const link = NAV_LINKS.find((l) => l.href === href)!;
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? 'page' : undefined}
              className={`${button} transition-colors ${
                current
                  ? 'border-[var(--color-green-pale)] text-[var(--color-green-pale)]'
                  : 'border-[var(--color-paper)]/70 bg-[var(--color-ink)]/40 hover:border-[var(--color-green-pale)] hover:text-[var(--color-green-pale)]'
              }`}
            >
              {t(`nav.${link.key}`)}
            </Link>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
        <GiftCta
          className={`${button} border-[var(--color-neon-yellow)] bg-[var(--color-neon-yellow)] text-[var(--color-ink)] transition-opacity hover:opacity-90 sm:flex-1`}
        />
        <BookCta
          target={book}
          label={t(`nav.${book.key}`)}
          className={`${button} border-[var(--color-green-pale)] bg-[var(--color-green-pale)] text-[var(--color-ink)] transition-opacity hover:opacity-90 sm:flex-1`}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3 px-1 pt-1 tracking-[0.08em] sm:tracking-[0.2em]">
        <NavLinks exclude={MENU_HREFS} />
      </div>
    </nav>
  );
}
