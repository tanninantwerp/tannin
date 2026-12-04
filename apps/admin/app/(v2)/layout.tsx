import './v2.css';

export const dynamic = 'force-dynamic';

/**
 * Admin v2, the main admin at / since 2026-12-05 (a route group, so no /v2 in
 * the URL): the same data and permissions as the original admin, with bigger
 * text, a status colour code and grouped home tiles. Everything is scoped under
 * `.v2` so the original admin, now at /old, looks exactly as before.
 */
export default function V2Layout({ children }: { children: React.ReactNode }) {
  return <div className="v2">{children}</div>;
}
