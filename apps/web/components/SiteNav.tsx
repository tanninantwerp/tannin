import Image from 'next/image';
import { VENUE } from '@tannin/core';
import { LanguageSwitcher } from './LanguageSwitcher';
import { HomeLink } from './home-link';
import { MainNav } from './MainNav';
import { ZENCHEF_BOOK, type BookTarget } from './nav-links';

/**
 * The header every page except the home page wears.
 *
 * The home page opens on the logo at full size instead - that is the one place
 * the mark gets the room it deserves. Everywhere else it shrinks to something
 * you click to get back.
 *
 * `book` decides where Reserve goes; it defaults to Zenchef (the real site) and
 * is overridden to the in-house flow on the pages that showcase it.
 */
export function SiteNav({ book = ZENCHEF_BOOK }: { book?: BookTarget } = {}) {
  return (
    <header className="border-b border-[var(--color-ink)]/10 bg-[var(--color-ink)] text-[var(--color-paper)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-5">
        <HomeLink className="shrink-0">
          {/*
              The two-tone mark, the same pair of inks the favicon shows. The paper
              version of logo.png used to be produced with `brightness-0 invert`,
              which crushes every pixel to black and flips it to white - legible, but
              it throws the teal "urban street wine" line away and leaves the mark
              flatter than the sign it is a picture of. See scripts/make-logo-dark.mjs.
            */}

          <Image
            src="/brand/logo-dark.png"
            alt={VENUE.name}
            width={1132}
            height={1090}
            className="h-11 w-auto"
          />
        </HomeLink>

        <LanguageSwitcher tone="dark" />

        {/* The same three rows as the home page, on their own line below. */}
        <div className="basis-full">
          <MainNav book={book} />
        </div>
      </div>
    </header>
  );
}
