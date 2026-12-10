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
  recipientName?: string | null;
  /** True when the voucher was refunded or cancelled after the sale. */
  cancelled?: boolean;
}

export interface VoucherSalesReport {
  to: string;
  /** The Antwerp calendar day covered, YYYY-MM-DD. */
  date: string;
  sales: VoucherSale[];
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

export function voucherSalesEmail(r: VoucherSalesReport): Message {
  const sold = r.sales.filter((s) => !s.cancelled);
  const totalCents = sold.reduce((sum, s) => sum + s.amountCents, 0);
  const count = sold.length;
  const day = longDate(r.date);
  const subject = `Gift vouchers sold ${r.date}: ${count} for € ${voucherAmountLabel(totalCents)}`;

  const lines = r.sales.map((s) => {
    const parts = [
      `${s.code}`,
      `€ ${voucherAmountLabel(s.amountCents)}`,
      antwerpTime(s.activatedAt),
      s.buyerEmail ? `bought by ${s.buyerEmail}` : '',
      s.recipientName ? `for ${s.recipientName}` : '',
      s.cancelled ? '(refunded or cancelled since)' : '',
    ].filter(Boolean);
    return parts;
  });

  const text = [
    `Gift vouchers sold online on ${day}`,
    '',
    ...lines.map((p) => `- ${p.join(', ')}`),
    '',
    `Total: ${count} voucher${count === 1 ? '' : 's'}, € ${voucherAmountLabel(totalCents)}`,
    '',
    'Every voucher is also in the admin under Vouchers.',
  ].join('\n');

  const rows = r.sales
    .map((s) => {
      const who = [s.buyerEmail ? `bought by ${s.buyerEmail}` : '', s.recipientName ? `for ${s.recipientName}` : '']
        .filter(Boolean)
        .join(', ');
      return `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #e5e2d9;font-family:'Courier New',monospace;font-size:16px;color:${INK};${s.cancelled ? 'text-decoration:line-through;' : ''}">${escape(s.code)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #e5e2d9;color:${INK};">€ ${voucherAmountLabel(s.amountCents)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #e5e2d9;color:${MUTED};font-size:13px;">${antwerpTime(s.activatedAt)}${who ? `<br>${escape(who)}` : ''}${s.cancelled ? '<br>Refunded or cancelled since' : ''}</td>
      </tr>`;
    })
    .join('');

  const html = layout(
    `<p style="margin:0 0 4px;">Gift vouchers sold online on ${escape(day)}.</p>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0;width:100%;border-top:1px solid #e5e2d9;">
       <tr>
         <td style="padding:8px 0;font-size:12px;color:${MUTED};">Number</td>
         <td style="padding:8px 0;font-size:12px;color:${MUTED};">Value</td>
         <td style="padding:8px 0;font-size:12px;color:${MUTED};">Paid at</td>
       </tr>
       ${rows}
     </table>
     <p style="margin:0 0 4px;"><strong>Total: ${count} voucher${count === 1 ? '' : 's'}, € ${voucherAmountLabel(totalCents)}</strong></p>
     <p style="margin:14px 0 0;font-size:13px;color:${MUTED};">Every voucher is also in the admin under Vouchers.</p>`,
  );

  return { to: r.to, subject, html, text };
}
