import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY } from '@/lib/supabase-keys';
import {
  antwerpDay,
  attemptId,
  availableFor,
  REFUND_REASON,
  refundPayment,
  refundRefusal,
  type RefundableVoucher,
} from '@/lib/voucherRefund';

/**
 * Refund a gift voucher bought online, for mistakes: the whole payment back
 * through Stripe, then the voucher cancelled so it can no longer be spent.
 *
 * Staff only, the same way as the PDF route: the caller's own token, so
 * row-level security decides whether this person may see the voucher at all,
 * and the cancel goes through void_gift_voucher, which checks the `vouchers`
 * permission again.
 *
 * Stripe first, then the voucher. If the cancel fails after Stripe refunded,
 * the web shop's charge.refunded webhook cancels it anyway; the other order
 * could leave a cancelled voucher with the money still taken.
 *
 * Needs STRIPE_SECRET_KEY on the admin Worker: a restricted key that may only
 * write refunds.
 */

export const dynamic = 'force-dynamic';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const ANON = SUPABASE_ANON_KEY;

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return NextResponse.json({ error: 'Staff only.' }, { status: 403 });

  const key = process.env.STRIPE_SECRET_KEY ?? '';
  if (!key) {
    return NextResponse.json(
      { error: 'Refunds are not set up yet: the admin has no Stripe key. Refund in the Stripe dashboard for now.' },
      { status: 503 },
    );
  }

  const { id, attempt } = (await req.json().catch(() => ({}))) as { id?: string; attempt?: string };
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'No such voucher.' }, { status: 404 });

  const asCaller = createClient(URL_, ANON, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data } = await asCaller
    .from('gift_vouchers')
    .select('code, amount_cents, balance_cents, status, source, stripe_payment_intent')
    .eq('id', id)
    .maybeSingle();
  const v = data as RefundableVoucher | null;
  if (!v?.code) return NextResponse.json({ error: 'No such voucher.' }, { status: 404 });

  const refusal = refundRefusal(v);
  if (refusal) return NextResponse.json({ error: refusal }, { status: 409 });

  const refund = await refundPayment(key, v.stripe_payment_intent as string, id, v.code, attemptId(attempt));
  if (!refund.ok) {
    // In the Worker's logs (Cloudflare observability), with Stripe's own words.
    console.error(
      `voucher refund ${v.code} refused: ${refund.reason} (${refund.stripeCode ?? '-'}) ${refund.stripeMessage ?? ''}`,
    );
    let message = refund.message;
    if (refund.reason === 'low_balance') {
      const when = await availableFor(key, v.amount_cents);
      if (when) message += ` Stripe expects enough money to be available from ${antwerpDay(when)}.`;
    }
    return NextResponse.json({ error: message, reason: refund.reason }, { status: 502 });
  }

  const { error } = await asCaller.rpc('void_gift_voucher', { in_id: id, in_reason: REFUND_REASON });
  if (error) {
    // Refunded but not cancelled here: Stripe's webhook to the web shop cancels it.
    console.error(`voucher refund ${v.code}: refunded in Stripe, cancel failed: ${error.message}`);
  }

  return NextResponse.json({
    code: v.code,
    amount_cents: v.amount_cents,
    refund: refund.refundId,
    status: refund.status,
    already_refunded: refund.alreadyRefunded,
    cancelled: !error,
  });
}
