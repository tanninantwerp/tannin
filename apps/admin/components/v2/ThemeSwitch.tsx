'use client';

import { useEffect, useState } from 'react';
import { applyTheme, DEFAULT_MODE, effectiveTheme, readStoredMode, storeMode, type ThemeMode } from '@/lib/theme';

const OPTIONS: { mode: ThemeMode; label: string; title: string }[] = [
  { mode: 'light', label: '☀ Day', title: 'Light screen' },
  { mode: 'dark', label: '☾ Night', title: 'Dark screen' },
  { mode: 'auto', label: 'Auto', title: 'Day from 8:00, night from 19:00' },
];

/**
 * Day | Night | Auto, in words, on top of every v2 page (sign-in and Print
 * included). Same stored setting as the original admin's ◐ button, so a
 * choice made on one carries to the other.
 */
export function ThemeSwitch() {
  const [mode, setMode] = useState<ThemeMode>(DEFAULT_MODE);

  useEffect(() => {
    setMode(readStoredMode());
  }, []);

  useEffect(() => {
    applyTheme(effectiveTheme(mode));
    if (mode !== 'auto') return;
    const recheck = () => applyTheme(effectiveTheme('auto'));
    const id = window.setInterval(recheck, 60_000);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [mode]);

  return (
    <div className="theme-switch" role="group" aria-label="Screen colour">
      {OPTIONS.map((o) => (
        <button
          key={o.mode}
          type="button"
          title={o.title}
          aria-pressed={mode === o.mode}
          onClick={() => {
            storeMode(o.mode);
            setMode(o.mode);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
