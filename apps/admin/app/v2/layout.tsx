import './v2.css';

export const dynamic = 'force-dynamic';

/**
 * The admin as it was until 2026-12-23, kept at /v2 (Sacha: "keep old admin
 * as v2"). The new admin is at /; the New / Old switch at the top moves
 * between them on the same screen. Everything is scoped under `.v2`; the
 * original admin from before 2026-12-05 stays at /old.
 */
export default function V2Layout({ children }: { children: React.ReactNode }) {
  return <div className="v2">{children}</div>;
}
