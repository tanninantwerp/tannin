/**
 * Who a voucher is from and who it is for, as one short line for the
 * admin's voucher list and detail. Online vouchers always have a buyer
 * email; the name they typed in "From" comes first when there is one.
 */
export interface VoucherPeople {
  from_name: string | null;
  buyer_email: string | null;
  recipient_name: string | null;
}

function clean(s: string | null | undefined): string {
  return (s ?? '').trim();
}

/** The buyer's name, or their email when they left the name empty. */
export function voucherFrom(v: VoucherPeople): string {
  return clean(v.from_name) || clean(v.buyer_email);
}

/**
 * "From Anna to Ben", "From Anna", "To Ben", or "No names". With
 * withEmail, the buyer email follows the name: "From Anna (anna@x.be) to Ben".
 */
export function voucherFromTo(v: VoucherPeople, withEmail = false): string {
  const email = withEmail ? voucherBuyerEmail(v) : '';
  const from = voucherFrom(v) + (email ? ` (${email})` : '');
  const to = clean(v.recipient_name);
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
