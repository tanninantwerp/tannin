'use client';

import Image from 'next/image';
import { voucherAmountLabel } from '@tannin/core';

/**
 * The gift voucher as the buyer fills it in (Sacha, 2026-12-17: the example
 * with made-up names put people off; show empty lines, and their own names and
 * amount as they type).
 *
 * The picture is the voucher PDF drawn with nothing filled in (renderOnline-
 * VoucherPdf with `blank`), one per language the PDF has: Dutch, and English
 * for English and French, as the PDF itself does. The names, note and amount
 * are laid over it at the PDF's own positions, measured in PDF points on the
 * A4 page (595.28 x 841.89), so they land on the card's lines at any width.
 * Sizes are in container units, so the text shrinks with the picture.
 *
 * The voucher number, date and QR are only made at payment, so those lines
 * stay empty; the caption says so.
 */

const W = 595.28;
const H = 841.89;
/** Left column and value box, as in packages/voucher/src/online.ts. */
const LEFT_X = 52;
const COL_W = 217.64;
const VALUE_X = 361;
const INK = '#000105';

const x = (pt: number) => `${(pt / W) * 100}%`;
const y = (pt: number) => `${(pt / H) * 100}%`;
const size = (pt: number) => `${(pt / W) * 100}cqw`;

/** A name on the card: 19pt, smaller for a long name, like `fit` in the PDF. */
function nameSize(text: string) {
  return Math.max(10, Math.min(19, (19 * 20) / Math.max(text.length, 1)));
}

/** Text sitting on a baseline measured from the top of the page. */
function OnLine({
  text,
  baseline,
  left,
  width,
  pt,
  font,
}: {
  text: string;
  baseline: number;
  left: number;
  width: number;
  pt: number;
  font: 'display' | 'body';
}) {
  if (!text) return null;
  return (
    <span
      className="absolute truncate leading-none"
      style={{
        left: x(left),
        width: x(width),
        // Voces and Work Sans sit about 0.78 of their size above the baseline.
        top: y(baseline - pt * 0.78),
        fontSize: size(pt),
        color: INK,
        fontFamily: font === 'display' ? 'var(--font-voces), serif' : 'var(--font-body)',
        fontWeight: font === 'body' ? 500 : 400,
      }}
    >
      {text}
    </span>
  );
}

export function VoucherPreview({
  locale,
  recipientName,
  fromName,
  note,
  amountEuros,
  alt,
  caption,
}: {
  locale: string;
  recipientName: string;
  fromName: string;
  note: string;
  amountEuros: number | undefined;
  alt: string;
  caption: string;
}) {
  const src = locale === 'nl' ? '/gift/voucher-blank-nl.webp' : '/gift/voucher-blank-en.webp';
  const amount =
    amountEuros && Number.isFinite(amountEuros) && amountEuros > 0
      ? voucherAmountLabel(Math.round(amountEuros * 100))
      : '';
  const to = recipientName.trim();
  const from = fromName.trim();
  const message = note.trim();

  return (
    <figure className="mx-auto mt-10 w-full max-w-sm">
      <div className="relative w-full border border-[var(--surface-edge)] shadow-sm [container-type:inline-size]">
        <Image src={src} alt={alt} width={840} height={1188} className="block w-full" priority />
        <OnLine text={to} baseline={503} left={LEFT_X} width={COL_W} pt={nameSize(to)} font="display" />
        <OnLine text={from} baseline={569} left={LEFT_X} width={COL_W} pt={nameSize(from)} font="display" />
        {message && (
          <span
            className="absolute overflow-hidden break-words"
            style={{
              left: x(LEFT_X),
              width: x(COL_W),
              top: y(629 - 11.5 * 0.78),
              // Two lines of 17pt, as the PDF has room for.
              height: y(17 * 2),
              fontSize: size(11.5),
              lineHeight: size(17),
              color: INK,
              fontFamily: 'var(--font-body)',
            }}
          >
            {message}
          </span>
        )}
        <OnLine text={amount} baseline={516} left={VALUE_X} width={COL_W - 40} pt={28} font="display" />
      </div>
      <figcaption className="mt-2 text-center text-[0.68rem] uppercase leading-relaxed tracking-[0.2em] text-[var(--text-muted)]">
        {caption}
      </figcaption>
    </figure>
  );
}
