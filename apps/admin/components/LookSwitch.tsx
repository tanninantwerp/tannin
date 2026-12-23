'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { otherPath } from '@/lib/look';

/**
 * New or old admin, at the top of every screen (Sacha, 2026-12-23). The new
 * admin lives at /, the one before it at /v2; the switch keeps you on the
 * same screen and remembers the choice on this device, so the home opens in
 * the look you picked last.
 */
export const LOOK_KEY = 'tannin-admin-look';

export function rememberLook(look: 'new' | 'old') {
  try {
    localStorage.setItem(LOOK_KEY, look);
  } catch {
    // Private mode: the switch still works, it just isn't remembered.
  }
}

export function savedLook(): 'new' | 'old' {
  try {
    return localStorage.getItem(LOOK_KEY) === 'old' ? 'old' : 'new';
  } catch {
    return 'new';
  }
}

export function LookSwitch() {
  const path = usePathname() || '/';
  const old = path === '/v2' || path.startsWith('/v2/');
  const item = (label: string, here: boolean, look: 'new' | 'old') =>
    here ? (
      <span aria-current="page" className="look-on">
        {label}
      </span>
    ) : (
      <Link href={otherPath(path)} onClick={() => rememberLook(look)} className="look-off">
        {label}
      </Link>
    );
  return (
    <nav aria-label="New or old admin" className="look-switch">
      {item('New', !old, 'new')}
      {item('Old', old, 'old')}
    </nav>
  );
}
