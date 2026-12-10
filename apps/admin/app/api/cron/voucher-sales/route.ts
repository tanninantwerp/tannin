import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { send, voucherSalesEmail, type VoucherSale } from '@tannin/email';
import { SUPABASE_SERVICE_KEY } from '@/lib/supabase-keys';
import { antwerpDate, reportDay, reportRecipients, utcWindow } from '@/lib/voucherSales';

/**
 * Once a day (07:00 UTC, see worker.ts), the gift vouchers sold online the day
 * before, by Antwerp date, mailed to the owners with each voucher number.
 *
 * Who gets it: the addresses in the VOUCHER_REPORT_TO secret, separated by
 * commas. Unset means nobody, and the job just answers what it found.
 *
 * Days with no sale send nothing, so the mail always means something.
 *
 * By hand, with the CRON_SECRET as a bearer token:
 *   ?date=2026-12-09   that day instead of yesterday
 *   ?dry=1             answer what would be sent, send nothing
 *
 * One small read of gift_vouchers a day (a few rows), so it costs next to no
 * Supabase egress.
 */

export const dynamic = 'force-dynamic';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';

interface Row {
  code: string | null;
  amount_cents: number;
  status: string;
  activated_at: string | null;
  buyer_email: string | null;
  recipient_name: string | null;
}

export async function GET(req: Request) {
  if (!SUPABASE_SERVICE_KEY) {
    return NextResponse.json({ error: 'The server is missing the Supabase secret key.' }, { status: 500 });
  }

  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  }

  const params = new URL(req.url).searchParams;
  const day = reportDay(params.get('date'), new Date());
  if (!day) return NextResponse.json({ error: 'date must be YYYY-MM-DD.' }, { status: 400 });
  const dry = params.get('dry') === '1';

  const db = createClient(URL_, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { from, to } = utcWindow(day);
  const { data, error } = await db
    .from('gift_vouchers')
    .select('code, amount_cents, status, activated_at, buyer_email, recipient_name')
    .eq('source', 'online')
    .not('activated_at', 'is', null)
    .gte('activated_at', from)
    .lt('activated_at', to)
    .order('activated_at', { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const sales: VoucherSale[] = ((data ?? []) as Row[])
    .filter((r) => r.code && r.activated_at && antwerpDate(new Date(r.activated_at)) === day)
    .map((r) => ({
      code: r.code as string,
      amountCents: r.amount_cents,
      activatedAt: r.activated_at as string,
      buyerEmail: r.buyer_email,
      recipientName: r.recipient_name,
      cancelled: r.status === 'void',
    }));

  const recipients = reportRecipients(process.env.VOUCHER_REPORT_TO);
  const summary = { day, sales: sales.map((s) => s.code), recipients: recipients.length };

  if (sales.length === 0 || recipients.length === 0 || dry) {
    return NextResponse.json({ ...summary, sent: 0, dry });
  }

  let sent = 0;
  for (const address of recipients) {
    const result = await send(voucherSalesEmail({ to: address, date: day, sales }));
    if (result.sent) sent++;
    else console.error(`voucher sales mail for ${day}: ${result.reason} ${result.detail ?? ''}`);
  }

  return NextResponse.json({ ...summary, sent });
}
