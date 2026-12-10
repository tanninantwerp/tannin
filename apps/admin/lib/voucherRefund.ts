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
  | { ok: false; message: string };

/**
 * A full refund of one payment. The idempotency key is the voucher's id, so
 * a double tap, or a retry after a dropped connection, never refunds twice.
 */
export async function refundPayment(
  key: string,
  paymentIntent: string,
  voucherId: string,
  code: string,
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
        'Idempotency-Key': `voucher-refund-${voucherId}`,
      },
      body,
    });
  } catch {
    return { ok: false, message: 'Could not reach Stripe. Nothing was refunded; try again.' };
  }

  const json = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    error?: { code?: string; message?: string };
  };

  if (res.ok) {
    if (json.status === 'failed' || json.status === 'canceled') {
      return { ok: false, message: `Stripe could not refund it (${json.status}). The voucher stays open.` };
    }
    return { ok: true, refundId: json.id ?? null, status: json.status ?? 'pending', alreadyRefunded: false };
  }
  if (json.error?.code === 'charge_already_refunded') {
    return { ok: true, refundId: null, status: 'succeeded', alreadyRefunded: true };
  }
  return { ok: false, message: `Stripe said no: ${json.error?.message ?? `error ${res.status}`}. The voucher stays open.` };
}
