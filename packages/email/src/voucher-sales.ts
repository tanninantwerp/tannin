import { voucherAmountLabel } from '@tannin/core';
import type { Message } from './send';
import { INK, MUTED, escape, layout } from './templates';

/**
 * The owners' daily list of gift vouchers sold online.
 *
 * Stripe's own "payment received" mails are a per-user Dashboard setting and
 * proved unreliable, and they do not carry the voucher number anyway. This one
 * comes from the admin, once a day, with the number staff will see at the bar.
 * English only: it goes to the owners, not to guests.
 */

export interface VoucherSale {
  code: string;
  amountCents: number;
  /** ISO timestamp the payment was confirmed. */
  activatedAt: string;
  buyerEmail?: string | null;
  /** The name the buyer typed in From, if any. */
  fromName?: string | null;
  recipientName?: string | null;
  /** Only set when the buyer asked for the voucher to go straight to the recipient. */
  recipientEmail?: string | null;
  /** True once the voucher was emailed to recipientEmail; otherwise only the buyer got it. */
  sentToRecipient?: boolean;
  /** True when the voucher was refunded or cancelled after the sale. */
  cancelled?: boolean;
}

/** A voucher bought online whose payment went back to the buyer that day. */
export interface VoucherRefund {
  code: string;
  amountCents: number;
  /** ISO timestamp the voucher was cancelled by the refund. */
  refundedAt: string;
  /** Where it was refunded: "Refunded in the admin" or "Refunded in Stripe". */
  how?: string | null;
}

export interface VoucherSalesReport {
  to: string;
  /** The Antwerp calendar day covered, YYYY-MM-DD. */
  date: string;
  sales: VoucherSale[];
  refunds?: VoucherRefund[];
}

function longDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${iso}T12:00:00Z`));
}

function antwerpTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Brussels',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

const cell = `padding:10px 0;border-bottom:1px solid #e5e2d9;`;

function headRow(labels: string[]): string {
  return `<tr>${labels.map((l) => `<td style="padding:8px 0;font-size:12px;color:${MUTED};">${l}</td>`).join('')}</tr>`;
}

/** "Anna (anna@x.be)", "Anna" or "anna@x.be". */
function nameEmail(name: string | null | undefined, email: string | null | undefined): string {
  const n = (name ?? '').trim();
  const e = (email ?? '').trim();
  return n && e ? `${n} (${e})` : n || e;
}

/** "From Anna (anna@x.be) to Ben (ben@x.be)": the buyer and who the voucher is for. */
function fromTo(s: VoucherSale): string {
  const from = nameEmail(s.fromName, s.buyerEmail);
  const to = nameEmail(s.recipientName, s.recipientEmail);
  if (from && to) return `From ${from} to ${to}`;
  if (from) return `From ${from}`;
  if (to) return `To ${to}`;
  return '';
}

/** Whether the voucher went to the recipient's inbox or only to the buyer. */
function sentLine(s: VoucherSale): string {
  if ((s.recipientEmail ?? '').trim()) return s.sentToRecipient ? 'Sent to recipient' : 'Not sent to recipient yet';
  return 'Only sent to buyer';
}

export function voucherSalesEmail(r: VoucherSalesReport): Message {
  const refunds = r.refunds ?? [];
  const sold = r.sales.filter((s) => !s.cancelled);
  const totalCents = sold.reduce((sum, s) => sum + s.amountCents, 0);
  const refundCents = refunds.reduce((sum, x) => sum + x.amountCents, 0);
  const count = sold.length;
  const day = longDate(r.date);
  const plural = (n: number) => `${n} voucher${n === 1 ? '' : 's'}`;

  const subjectParts = [
    r.sales.length > 0 ? `${count} sold for € ${voucherAmountLabel(totalCents)}` : '',
    refunds.length > 0 ? `${refunds.length} refunded for € ${voucherAmountLabel(refundCents)}` : '',
  ].filter(Boolean);
  const subject =
    refunds.length === 0
      ? `Gift vouchers sold ${r.date}: ${count} for € ${voucherAmountLabel(totalCents)}`
      : `Gift vouchers ${r.date}: ${subjectParts.join(', ')}`;

  const saleLines = r.sales.map((s) =>
    [
      `${s.code}`,
      `€ ${voucherAmountLabel(s.amountCents)}`,
      antwerpTime(s.activatedAt),
      fromTo(s),
      sentLine(s),
      s.cancelled ? '(refunded or cancelled since)' : '',
    ].filter(Boolean),
  );
  const refundLines = refunds.map((x) =>
    [`${x.code}`, `€ ${voucherAmountLabel(x.amountCents)}`, antwerpTime(x.refundedAt), x.how ?? ''].filter(
      Boolean,
    ),
  );

  const text = [
    ...(r.sales.length > 0
      ? [
          `Gift vouchers sold online on ${day}`,
          '',
          ...saleLines.map((p) => `- ${p.join(', ')}`),
          '',
          `Total: ${plural(count)}, € ${voucherAmountLabel(totalCents)}`,
          '',
        ]
      : [`No gift vouchers sold online on ${day}.`, '']),
    ...(refunds.length > 0
      ? [
          `Refunded on ${day}`,
          '',
          ...refundLines.map((p) => `- ${p.join(', ')}`),
          '',
          `Refunded: ${plural(refunds.length)}, € ${voucherAmountLabel(refundCents)}`,
          '',
        ]
      : []),
    'Every voucher is also in the admin under Vouchers.',
  ].join('\n');

  const saleRows = r.sales
    .map((s) => {
      const who = fromTo(s);
      return `<tr>
        <td style="${cell}font-family:'Courier New',monospace;font-size:16px;color:${INK};${s.cancelled ? 'text-decoration:line-through;' : ''}">${escape(s.code)}</td>
        <td style="${cell}color:${INK};">€ ${voucherAmountLabel(s.amountCents)}</td>
        <td style="${cell}color:${MUTED};font-size:13px;">${antwerpTime(s.activatedAt)}${who ? `<br>${escape(who)}` : ''}<br>${escape(sentLine(s))}${s.cancelled ? '<br>Refunded or cancelled since' : ''}</td>
      </tr>`;
    })
    .join('');

  const refundRows = refunds
    .map(
      (x) => `<tr>
        <td style="${cell}font-family:'Courier New',monospace;font-size:16px;color:${INK};">${escape(x.code)}</td>
        <td style="${cell}color:${INK};">€ ${voucherAmountLabel(x.amountCents)}</td>
        <td style="${cell}color:${MUTED};font-size:13px;">${antwerpTime(x.refundedAt)}${x.how ? `<br>${escape(x.how)}` : ''}</td>
      </tr>`,
    )
    .join('');

  const table = (head: string[], rows: string) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0;width:100%;border-top:1px solid #e5e2d9;">${headRow(head)}${rows}</table>`;

  const salesHtml =
    r.sales.length > 0
      ? `<p style="margin:0 0 4px;">Gift vouchers sold online on ${escape(day)}.</p>
     ${table(['Number', 'Value', 'Paid at'], saleRows)}
     <p style="margin:0 0 4px;"><strong>Total: ${plural(count)}, € ${voucherAmountLabel(totalCents)}</strong></p>`
      : `<p style="margin:0 0 4px;">No gift vouchers sold online on ${escape(day)}.</p>`;

  const refundsHtml =
    refunds.length > 0
      ? `<p style="margin:28px 0 4px;">Refunded on ${escape(day)}.</p>
     ${table(['Number', 'Refunded', 'At'], refundRows)}
     <p style="margin:0 0 4px;"><strong>Refunded: ${plural(refunds.length)}, € ${voucherAmountLabel(refundCents)}</strong></p>`
      : '';

  const html = layout(
    `${salesHtml}${refundsHtml}
     <p style="margin:14px 0 0;font-size:13px;color:${MUTED};">Every voucher is also in the admin under Vouchers.</p>`,
  );

  return { to: r.to, subject, html, text };
}
