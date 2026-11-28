'use client';

import { useState } from 'react';
import { getDb } from '@/lib/supabase';
import { displayIdentity, MIN_PASSWORD, passwordError } from '@/lib/identity';

/**
 * Change your own PIN.
 *
 * Needs no permission and no server route: Supabase lets a signed-in user
 * update their own password with their own session, so the service-role key
 * stays out of it. Setting somebody else's PIN is still People-only
 * (PUT /api/staff).
 *
 * The current PIN is checked first, by signing in with it. That stops anyone
 * who picks up a phone left signed in from locking its owner out, and gives a
 * fresh sign-in, which Supabase's "secure password change" setting wants
 * before it accepts a new password.
 */
export function ChangePin() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const digits = (v: string) => v.replace(/\D/g, '');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    const bad = passwordError(next);
    if (bad) return setError(bad);
    if (next !== again) return setError('The two new PINs are not the same.');
    if (next === current) return setError('That is your current PIN. Pick a new one.');

    setBusy(true);
    try {
      const db = getDb();
      const { data } = await db.auth.getUser();
      const email = data.user?.email;
      if (!email) return setError('Your session has expired. Sign in again.');

      const { error: wrong } = await db.auth.signInWithPassword({ email, password: current });
      if (wrong) return setError('Your current PIN is not right.');

      const { error: err } = await db.auth.updateUser({ password: next });
      if (err) return setError(err.message || 'Could not change your PIN.');

      setNotice(`New PIN saved for ${displayIdentity(email)}. Use it next time you sign in.`);
    } finally {
      // Cleared whatever happened: no reason for PINs to sit in a form on a shared phone.
      setCurrent('');
      setNext('');
      setAgain('');
      setBusy(false);
    }
  }

  const field = (
    id: string,
    label: string,
    value: string,
    set: (v: string) => void,
    autoComplete: string,
  ) => (
    <label htmlFor={id} className="grid gap-1 text-[0.82rem]">
      {label}
      <input
        id={id}
        type={show ? 'text' : 'password'}
        required
        inputMode="numeric"
        pattern="[0-9]*"
        minLength={id === 'current-pin' ? undefined : MIN_PASSWORD}
        value={value}
        onChange={(e) => set(digits(e.target.value))}
        autoComplete={autoComplete}
        className="field"
      />
    </label>
  );

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <h1 className="text-lg font-semibold">My PIN</h1>
      <p className="mt-1 text-sm text-[var(--text-muted)]">
        Change the PIN you sign in with. At least {MIN_PASSWORD} digits.
      </p>

      <form onSubmit={save} className="card mt-5 grid gap-4 p-5">
        {field('current-pin', 'Current PIN', current, setCurrent, 'current-password')}
        {field('new-pin', 'New PIN', next, setNext, 'new-password')}
        {field('new-pin-again', 'New PIN again', again, setAgain, 'new-password')}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy} className="btn btn-primary">
            {busy ? 'Saving…' : 'Save new PIN'}
          </button>
          <button type="button" onClick={() => setShow(!show)} className="btn btn-quiet">
            {show ? 'Hide' : 'Show'}
          </button>
        </div>

        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        {notice && <p className="text-sm">{notice}</p>}
      </form>

      <p className="mt-4 text-[0.78rem] text-[var(--text-muted)]">
        Forgot your PIN? Somebody with People access can set a new one for you.
      </p>
    </main>
  );
}
