'use client';

import { useState } from 'react';
import { getDb } from '@/lib/supabase';
import { MIN_PASSWORD, passwordError } from '@/lib/identity';

/**
 * Change your own PIN.
 *
 * The current PIN is checked first, by signing in with it again. The admin
 * runs on shared phones behind the bar, and without that check anyone who
 * picks up a phone left signed in could lock its owner out by setting a PIN
 * only they know.
 *
 * The new PIN goes through `auth.updateUser`, which can only change the
 * signed-in account. Nobody else's PIN can be reached from here.
 */
export function ChangePin() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function save(e: React.SyntheticEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    const rule = passwordError(next);
    if (rule) return setError(rule);
    if (next !== again) return setError('The two new PINs are not the same.');
    if (next === current) return setError('The new PIN is the same as the current one.');

    setBusy(true);
    const db = getDb();
    const { data } = await db.auth.getUser();
    const email = data.user?.email;
    if (!email) {
      setBusy(false);
      return setError('You are not signed in any more. Sign in and try again.');
    }

    const { error: wrong } = await db.auth.signInWithPassword({ email, password: current });
    if (wrong) {
      setBusy(false);
      return setError('That is not your current PIN.');
    }

    const { error: failed } = await db.auth.updateUser({ password: next });
    setBusy(false);
    if (failed) return setError(failed.message || 'Could not change your PIN.');

    setCurrent('');
    setNext('');
    setAgain('');
    setNotice('Your PIN is changed. Use the new one next time you sign in.');
  }

  const digits = (v: string) => v.replace(/\D/g, '');
  const type = show ? 'text' : 'password';

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <h1 className="text-lg font-semibold">My PIN</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
        Change the PIN you sign in with. At least {MIN_PASSWORD} digits.
      </p>

      <form onSubmit={save} className="card mt-6 grid gap-3 p-5">
        <label className="grid gap-1 text-[0.82rem]">
          Current PIN
          <input
            type={type}
            required
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(digits(e.target.value))}
            className="field"
          />
        </label>
        <label className="grid gap-1 text-[0.82rem]">
          New PIN
          <input
            type={type}
            required
            inputMode="numeric"
            pattern="[0-9]*"
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(digits(e.target.value))}
            className="field"
          />
        </label>
        <label className="grid gap-1 text-[0.82rem]">
          New PIN again
          <input
            type={type}
            required
            inputMode="numeric"
            pattern="[0-9]*"
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(digits(e.target.value))}
            className="field"
          />
        </label>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setShow(!show)} className="btn btn-quiet">
            {show ? 'Hide' : 'Show'}
          </button>
          <button type="submit" disabled={busy} className="btn btn-primary flex-1">
            {busy ? 'Saving…' : 'Change PIN'}
          </button>
        </div>

        {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
        {notice && <p role="status" className="text-sm">{notice}</p>}
      </form>
    </main>
  );
}
