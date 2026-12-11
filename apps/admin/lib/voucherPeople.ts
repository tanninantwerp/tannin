import { voucherDateLabel } from '@tannin/core';

/**
 * Who a voucher is from and who it is for, as one short line for the
 * admin's voucher list and detail. Online vouchers always have a buyer
 * email; the name they typed in "From" comes first when there is one.
 */
export interface VoucherPeople {
  from_name: string | null;
  buyer_email: string | null;
  recipient_name: string | null;
  /** Only set when the buyer asked for the voucher to go straight to the recipient. */
  recipient_email?: string | null;
}

/** Where the voucher was mailed: emailed_at is the buyer's copy, recipient_emailed_at the recipient's. */
export interface VoucherMailing extends VoucherPeople {
  source: 'online' | 'bar';
  emailed_at?: string | null;
  recipient_emailed_at?: string | null;
}

function clean(s: string | null | undefined): string {
  return (s ?? '').trim();
}

/** The buyer's name, or their email when they left the name empty. */
export function voucherFrom(v: VoucherPeople): string {
  return clean(v.from_name) || clean(v.buyer_email);
}

/** The recipient's name with their email in brackets: "Ben (ben@x.be)", "Ben", "ben@x.be" or "". */
export function voucherTo(v: VoucherPeople): string {
  const name = clean(v.recipient_name);
  const email = clean(v.recipient_email);
  if (name && email) return `${name} (${email})`;
  return name || email;
}

/**
 * "From Anna to Ben", "From Anna", "To Ben", or "No names". With
 * withEmail, each email follows its name: "From Anna (anna@x.be) to Ben (ben@x.be)".
 */
export function voucherFromTo(v: VoucherPeople, withEmail = false): string {
  const email = withEmail ? voucherBuyerEmail(v) : '';
  const from = voucherFrom(v) + (email ? ` (${email})` : '');
  const to = withEmail ? voucherTo(v) : clean(v.recipient_name);
  if (from && to) return `From ${from} to ${to}`;
  if (from) return `From ${from}`;
  if (to) return `To ${to}`;
  return 'No names';
}

/** The buyer email, only when it adds something the name doesn't show. */
export function voucherBuyerEmail(v: VoucherPeople): string {
  const email = clean(v.buyer_email);
  return email && clean(v.from_name) ? email : '';
}

/** The Antwerp calendar day of a timestamp, written as the admin writes dates (11/12/2026). */
function antwerpDay(iso: string): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date(iso));
  return voucherDateLabel(day);
}

/**
 * Whether the voucher went to the recipient by email or only to the buyer.
 * Null for a paper voucher sold at the bar: nothing is mailed for those.
 * With withDate, the day it was sent follows: "Sent to recipient on 11/12/2026".
 */
export function voucherSentLine(v: VoucherMailing, withDate = false): string | null {
  if (v.source !== 'online') return null;
  const on = (iso: string | null | undefined) => (withDate && iso ? ` on ${antwerpDay(iso)}` : '');
  if (clean(v.recipient_email)) {
    return v.recipient_emailed_at ? `Sent to recipient${on(v.recipient_emailed_at)}` : 'Not sent to recipient yet';
  }
  return v.emailed_at ? `Only sent to buyer${on(v.emailed_at)}` : 'Not emailed yet';
}
