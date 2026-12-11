import { describe, expect, it, vi } from 'vitest';
import {
  antwerpDay,
  attemptId,
  availableFor,
  explainRefundError,
  isRefund,
  refundPayment,
  refundRefusal,
  REFUND_REASON,
  type RefundableVoucher,
} from './voucherRefund';

const voucher: RefundableVoucher = {
  code: '10001',
  amount_cents: 2000,
  balance_cents: 2000,
  status: 'active',
  source: 'online',
  stripe_payment_intent: 'pi_test_123',
};

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe('refundRefusal', () => {
  it('lets an unused online voucher be refunded', () => {
    expect(refundRefusal(voucher)).toBeNull();
  });

  it('refuses bar vouchers, cancelled ones, ones without a payment and part-spent ones', () => {
    expect(refundRefusal({ ...voucher, source: 'bar' })).toMatch(/bar voucher/);
    expect(refundRefusal({ ...voucher, status: 'void' })).toMatch(/already/);
    expect(refundRefusal({ ...voucher, stripe_payment_intent: null })).toMatch(/no Stripe payment/);
    expect(refundRefusal({ ...voucher, balance_cents: 500 })).toMatch(/already spent/);
  });
});

describe('refundPayment', () => {
  it('asks Stripe for a full refund of that payment, once per voucher', async () => {
    const f = fakeFetch(200, { id: 're_1', status: 'succeeded' });
    const out = await refundPayment('sk_test_x', 'pi_test_123', 'uuid-1', '10001', 'try-1', f);
    expect(out).toEqual({ ok: true, refundId: 're_1', status: 'succeeded', alreadyRefunded: false });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.stripe.com/v1/refunds');
    const headers = init.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('voucher-refund-uuid-1-try-1');
    expect(headers.Authorization).toBe('Bearer sk_test_x');
    const body = init.body as URLSearchParams;
    expect(body.get('payment_intent')).toBe('pi_test_123');
    expect(body.has('amount')).toBe(false);
  });

  it('treats a payment refunded earlier in the Stripe dashboard as done', async () => {
    const f = fakeFetch(400, { error: { code: 'charge_already_refunded', message: 'already' } });
    const out = await refundPayment('sk_test_x', 'pi', 'id', '10001', 'a', f);
    expect(out).toMatchObject({ ok: true, alreadyRefunded: true });
  });

  it('keeps the voucher open when Stripe refuses or cannot be reached', async () => {
    const no = await refundPayment('k', 'pi', 'id', 'c', 'a', fakeFetch(400, { error: { message: 'No such payment' } }));
    expect(no).toMatchObject({ ok: false, reason: 'other', stripeMessage: 'No such payment' });
    if (!no.ok) expect(no.message).toBe('Stripe did not refund it. Stripe said: No such payment Nothing was refunded and the voucher stays open.');
    const failed = await refundPayment('k', 'pi', 'id', 'c', 'a', fakeFetch(200, { id: 're', status: 'failed' }));
    expect(failed).toMatchObject({ ok: false, reason: 'refund_failed' });
    const down = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await refundPayment('k', 'pi', 'id', 'c', 'a', down)).toMatchObject({ ok: false, reason: 'unreachable' });
  });

  it('says plainly when the Stripe balance is too low (Bancontact refunds fail, they do not wait)', async () => {
    const low = await refundPayment(
      'k',
      'pi',
      'id',
      'c',
      'a',
      fakeFetch(400, { error: { code: 'balance_insufficient', type: 'invalid_request_error', message: 'Insufficient funds' } }),
    );
    expect(low).toMatchObject({ ok: false, reason: 'low_balance', stripeCode: 'balance_insufficient' });
    if (!low.ok) expect(low.message).toMatch(/Not enough money is available/);
    const later = await refundPayment('k', 'pi', 'id', 'c', 'a', fakeFetch(200, { id: 're', status: 'failed', failure_reason: 'insufficient_funds' }));
    expect(later).toMatchObject({ ok: false, reason: 'low_balance' });
  });

  it('keeps a card refund that waits for money as pending, not failed', async () => {
    const out = await refundPayment('k', 'pi', 'id', 'c', 'a', fakeFetch(200, { id: 're_2', status: 'pending' }));
    expect(out).toEqual({ ok: true, refundId: 're_2', status: 'pending', alreadyRefunded: false });
  });
});

describe('explainRefundError', () => {
  it('names a bad key and a key without refund rights', () => {
    expect(explainRefundError(401, { message: 'Invalid API Key' }).reason).toBe('bad_key');
    expect(
      explainRefundError(403, { message: 'The provided key does not have the required permissions for this endpoint' }).reason,
    ).toBe('no_permission');
  });
});

describe('attemptId', () => {
  it('keeps a sane id from the browser and makes one otherwise', () => {
    expect(attemptId('3f1c2d4e-aaaa-bbbb-cccc-111122223333')).toBe('3f1c2d4e-aaaa-bbbb-cccc-111122223333');
    const made = attemptId('bad id; drop');
    expect(made).toMatch(/^[0-9a-f-]{36}$/);
    expect(attemptId(undefined)).not.toBe(attemptId(undefined));
  });
});

describe('availableFor', () => {
  function stripe(balance: unknown, txs: unknown) {
    return vi.fn(async (url: string) =>
      new Response(JSON.stringify(String(url).includes('/v1/balance_transactions') ? txs : balance), { status: 200 }),
    ) as unknown as typeof fetch;
  }

  it('finds the day enough pending money clears', async () => {
    const f = stripe(
      { available: [{ amount: 0, currency: 'eur' }] },
      {
        data: [
          { net: 4965, currency: 'eur', status: 'pending', available_on: 1797379200 },
          { net: 1965, currency: 'eur', status: 'pending', available_on: 1797292800 },
          { net: 1965, currency: 'eur', status: 'pending', available_on: 1797292800 },
        ],
      },
    );
    expect(await availableFor('k', 2000, f)).toBe(1797292800);
    expect(antwerpDay(1797292800)).toBe('Tuesday 15 December');
  });

  it('gives no day when the key cannot read the balance', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 403 })) as unknown as typeof fetch;
    expect(await availableFor('k', 2000, f)).toBeNull();
  });
});

describe('isRefund', () => {
  it('knows refunds from here and from the Stripe dashboard, not other cancels', () => {
    expect(isRefund(REFUND_REASON)).toBe(true);
    expect(isRefund('Refunded in Stripe')).toBe(true);
    expect(isRefund('Not paid')).toBe(false);
    expect(isRefund('lost')).toBe(false);
    expect(isRefund(null)).toBe(false);
  });
});
