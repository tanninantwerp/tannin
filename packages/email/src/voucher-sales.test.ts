import { describe, expect, it } from 'vitest';
import { voucherSalesEmail } from './voucher-sales';

describe('voucherSalesEmail', () => {
  const mail = voucherSalesEmail({
    to: 'owner@example.com',
    date: '2026-12-09',
    sales: [
      { code: '10001', amountCents: 2000, activatedAt: '2026-12-09T08:41:19Z', buyerEmail: 'a@example.com' },
      {
        code: '10004',
        amountCents: 2500,
        activatedAt: '2026-12-09T12:00:00Z',
        buyerEmail: 'anna@example.com',
        fromName: 'Anna',
        recipientName: 'Ben',
      },
      { code: '10002', amountCents: 2000, activatedAt: '2026-12-09T21:10:37Z', recipientName: 'Marieke <3' },
      { code: '10003', amountCents: 5000, activatedAt: '2026-12-09T22:00:00Z', cancelled: true },
    ],
  });

  it('lists every voucher number with its value and Antwerp time', () => {
    expect(mail.to).toBe('owner@example.com');
    expect(mail.text).toContain('- 10001, € 20, 09:41, From a@example.com');
    expect(mail.text).toContain('- 10002, € 20, 22:10, To Marieke <3');
    expect(mail.html).toContain('10001');
    expect(mail.html).toContain('10002');
  });

  it('shows who bought the voucher and who it is for', () => {
    expect(mail.text).toContain('- 10004, € 25, 13:00, From Anna (anna@example.com) to Ben');
    expect(mail.html).toContain('From Anna (anna@example.com) to Ben');
  });

  it('shows the recipient email and whether the voucher went to them or only to the buyer', () => {
    expect(mail.text).toContain('- 10004, € 25, 13:00, From Anna (anna@example.com) to Ben, Only sent to buyer');
    const direct = voucherSalesEmail({
      to: 'owner@example.com',
      date: '2026-12-09',
      sales: [
        {
          code: '10005',
          amountCents: 5000,
          activatedAt: '2026-12-09T12:00:00Z',
          buyerEmail: 'anna@example.com',
          fromName: 'Anna',
          recipientName: 'Ben',
          recipientEmail: 'ben@example.com',
          sentToRecipient: true,
        },
      ],
    });
    expect(direct.text).toContain('From Anna (anna@example.com) to Ben (ben@example.com), Sent to recipient');
    expect(direct.html).toContain('to Ben (ben@example.com)<br>Sent to recipient');
  });

  it('leaves refunded vouchers out of the total but still shows them', () => {
    expect(mail.subject).toBe('Gift vouchers sold 2026-12-09: 3 for € 65');
    expect(mail.text).toContain('Total: 3 vouchers, € 65');
    expect(mail.text).toContain('10003, € 50, 23:00, Only sent to buyer, (refunded or cancelled since)');
  });

  it('escapes what buyers typed', () => {
    expect(mail.html).toContain('Marieke &lt;3');
    expect(mail.html).not.toContain('Marieke <3');
  });

  it('keeps the old subject on days without refunds', () => {
    expect(mail.subject).not.toContain('refunded');
    expect(mail.text).not.toContain('Refunded on');
  });
});

describe('voucherSalesEmail with refunds', () => {
  it('lists refunds with number and amount next to the sales', () => {
    const mail = voucherSalesEmail({
      to: 'o@example.com',
      date: '2026-12-11',
      sales: [{ code: '10004', amountCents: 3000, activatedAt: '2026-12-11T10:00:00Z' }],
      refunds: [{ code: '10001', amountCents: 2000, refundedAt: '2026-12-11T15:30:00Z', how: 'Refunded in the admin' }],
    });
    expect(mail.subject).toBe('Gift vouchers 2026-12-11: 1 sold for € 30, 1 refunded for € 20');
    expect(mail.text).toContain('- 10001, € 20, 16:30, Refunded in the admin');
    expect(mail.text).toContain('Refunded: 1 voucher, € 20');
    expect(mail.html).toContain('10001');
  });

  it('still makes sense on a day with only refunds', () => {
    const mail = voucherSalesEmail({
      to: 'o@example.com',
      date: '2026-12-12',
      sales: [],
      refunds: [{ code: '10002', amountCents: 2000, refundedAt: '2026-12-12T09:00:00Z', how: 'Refunded in Stripe' }],
    });
    expect(mail.subject).toBe('Gift vouchers 2026-12-12: 1 refunded for € 20');
    expect(mail.text).toContain('No gift vouchers sold online on Saturday, 12 December 2026.');
    expect(mail.text).toContain('- 10002, € 20, 10:00, Refunded in Stripe');
  });
});

