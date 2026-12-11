/**
 * Refunding a gift voucher bought online: the Stripe half.
 *
 * Kept apart from the route so the rules and the call to Stripe can be tested
 * without a server, and without ever touching a real payment: the tests hand
 * in their own fetch.
 */

/** The void_reason a refund leaves, from here or from the Stripe dashboard (the web webhook). */
export const REFUND_REASON = 'Refunded in the admin';

/** True when a cancelled voucher was cancelled by a refund, either way. */
export function isRefund(voidReason: string | null | undefined): boolean {
  return /^refunded/i.test(voidReason ?? '');
}

export interface RefundableVoucher {
  code: string;
  amount_cents: number;
  balance_cents: number;
  status: string;
  source: string;
  stripe_payment_intent: string | null;
}

/** Why a voucher cannot be refunded from the admin, or null when it can. */
export function refundRefusal(v: RefundableVoucher): string | null {
  if (v.source !== 'online') return 'Only vouchers bought online were paid through Stripe. Cancel a bar voucher instead.';
  if (v.status !== 'active') return 'This voucher is already cancelled or refunded.';
  if (!v.stripe_payment_intent) return 'This voucher has no Stripe payment to refund.';
  if (v.balance_cents !== v.amount_cents) {
    return 'Part of this voucher is already spent. Refund the right amount in Stripe by hand, then cancel the voucher here.';
  }
  return null;
}

export type StripeRefundResult =
  | { ok: true; refundId: string | null; status: string; alreadyRefunded: boolean }
  | { ok: false; message: string; reason: RefundFailure; stripeCode: string | null; stripeMessage: string | null };

/** What kind of no Stripe gave, so the admin can say it plainly and decide whether a retry later can work. */
export type RefundFailure = 'low_balance' | 'no_permission' | 'bad_key' | 'unreachable' | 'refund_failed' | 'other';

interface StripeError {
  code?: string;
  type?: string;
  message?: string;
}

/**
 * Stripe's refusal in plain words. Refunds are paid from the money that is
 * already *available* in Stripe, not from payments that are still pending:
 * a card refund then waits as pending, but Bancontact and other non-card
 * refunds are refused straight away.
 */
export function explainRefundError(httpStatus: number, err: StripeError | undefined): { reason: RefundFailure; message: string } {
  const code = err?.code ?? '';
  const text = err?.message ?? '';
  if (code === 'balance_insufficient' || code === 'insufficient_funds' || /insufficient/i.test(text)) {
    return {
      reason: 'low_balance',
      message:
        'Not enough money is available in Stripe yet. Stripe pays refunds only from money that has cleared, not from recent payments that are still pending, and a Bancontact refund cannot wait in line the way a card refund does. Nothing was refunded and the voucher stays open. Press Refund again once the money is available.',
    };
  }
  if (httpStatus === 401) {
    return {
      reason: 'bad_key',
      message:
        'Stripe did not accept the admin\'s Stripe key (it may have been deleted or rolled). Nothing was refunded and the voucher stays open. Put a new key in STRIPE_SECRET_KEY on the admin, or refund in the Stripe dashboard.',
    };
  }
  if (httpStatus === 403 || /permission/i.test(text)) {
    return {
      reason: 'no_permission',
      message:
        'The admin\'s Stripe key is not allowed to make refunds. Nothing was refunded and the voucher stays open. Give the key Refunds: Write in Stripe, or refund in the Stripe dashboard.',
    };
  }
  const said = text ? `Stripe said: ${text}` : `Stripe answered with error ${httpStatus}.`;
  return { reason: 'other', message: `Stripe did not refund it. ${said} Nothing was refunded and the voucher stays open.` };
}

/**
 * A full refund of one payment. The idempotency key is the voucher's id plus
 * one refund attempt (one press of Refund and OK), so a double tap or a retry
 * after a dropped connection never refunds twice, while pressing Refund again
 * later really asks Stripe again: Stripe keeps the answer to a key for 24
 * hours, a refusal included.
 */
export async function refundPayment(
  key: string,
  paymentIntent: string,
  voucherId: string,
  code: string,
  attempt: string,
  doFetch: typeof fetch = fetch,
): Promise<StripeRefundResult> {
  const body = new URLSearchParams({
    payment_intent: paymentIntent,
    reason: 'requested_by_customer',
    'metadata[voucher_code]': code,
    'metadata[refunded_from]': 'admin',
  });
  let res: Response;
  try {
    res = await doFetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `voucher-refund-${voucherId}-${attempt}`,
      },
      body,
    });
  } catch {
    return {
      ok: false,
      reason: 'unreachable',
      message: 'Could not reach Stripe. Nothing was refunded and the voucher stays open; try again.',
      stripeCode: null,
      stripeMessage: null,
    };
  }

  const json = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    failure_reason?: string;
    error?: StripeError;
  };

  if (res.ok) {
    if (json.status === 'failed' || json.status === 'canceled') {
      const low = json.failure_reason === 'insufficient_funds';
      return {
        ok: false,
        reason: low ? 'low_balance' : 'refund_failed',
        message: low
          ? explainRefundError(402, { code: 'insufficient_funds' }).message
          : `Stripe could not refund it (${json.failure_reason ?? json.status}). Nothing was refunded and the voucher stays open.`,
        stripeCode: json.failure_reason ?? json.status,
        stripeMessage: null,
      };
    }
    return { ok: true, refundId: json.id ?? null, status: json.status ?? 'pending', alreadyRefunded: false };
  }
  if (json.error?.code === 'charge_already_refunded') {
    return { ok: true, refundId: null, status: 'succeeded', alreadyRefunded: true };
  }
  const plain = explainRefundError(res.status, json.error);
  return { ok: false, ...plain, stripeCode: json.error?.code ?? null, stripeMessage: json.error?.message ?? null };
}

/** A refund attempt id from the browser: letters, digits and dashes only, or a fresh one. */
export function attemptId(raw: unknown): string {
  return typeof raw === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(raw) ? raw : crypto.randomUUID();
}

/**
 * When enough money will be available in Stripe for a refund of `cents`, as a
 * Unix time, from the current available balance and the pending payments'
 * available_on dates. Null when it cannot tell (the key may not read the
 * balance; that is fine, the message then gives no date).
 */
export async function availableFor(key: string, cents: number, doFetch: typeof fetch = fetch): Promise<number | null> {
  try {
    const headers = { Authorization: `Bearer ${key}` };
    const [balRes, txRes] = await Promise.all([
      doFetch('https://api.stripe.com/v1/balance', { headers }),
      doFetch('https://api.stripe.com/v1/balance_transactions?limit=100', { headers }),
    ]);
    if (!balRes.ok || !txRes.ok) return null;
    const bal = (await balRes.json()) as { available?: { amount: number; currency: string }[] };
    const tx = (await txRes.json()) as { data?: { net: number; currency: string; status: string; available_on: number }[] };
    let have = (bal.available ?? []).filter((a) => a.currency === 'eur').reduce((s, a) => s + a.amount, 0);
    if (have >= cents) return null;
    const pending = (tx.data ?? [])
      .filter((t) => t.status === 'pending' && t.currency === 'eur')
      .sort((a, b) => a.available_on - b.available_on);
    for (const t of pending) {
      have += t.net;
      if (have >= cents) return t.available_on;
    }
    return null;
  } catch {
    return null;
  }
}

/** "Tuesday 15 December", in Antwerp time. */
export function antwerpDay(unix: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Brussels',
  }).format(new Date(unix * 1000));
}
