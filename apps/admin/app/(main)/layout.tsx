import './v2.css';
import './v3.css';

export const dynamic = 'force-dynamic';

/**
 * The new admin at / (Sacha, 2026-12-23): the same screens and permissions as
 * /v2, with a new home (today's hours, screens with live counts, what needs a
 * look) and a calmer look. `.v2` keeps the shared base styles, `.v3` holds
 * what is new (v3.css), so /v2 and /old look exactly as before.
 */
export default function MainLayout({ children }: { children: React.ReactNode }) {
  return <div className="v2 v3">{children}</div>;
}
