import Link from 'next/link';
import { V2Gate } from '@/components/v3/V2Gate';
import { PageHead } from '@/components/v3/ui';

const MENUS = [
  { href: '/print/food', title: 'Food menu', paper: 'A4 landscape, fold to A5', icon: '🍽', w: 176, h: 124, lines: 12 },
  { href: '/print/night', title: 'Afterhours menu', paper: 'A4 landscape, fold in half', icon: '🌙', w: 88, h: 124, lines: 9 },
  { href: '/print/wine', title: 'Wine list', paper: 'A4 portrait, by section', icon: '🍷', w: 96, h: 136, lines: 14 },
];

export default function Page() {
  return (
    <V2Gate needs={['menu', 'drinks']}>
      <main className="admin-main">
        <PageHead
          title="Print"
          intro="Built from the live menu. Open one and tap Print (on the iPad, then Share > Print)."
          more="Each page builds a PDF at the menu's own paper size and orientation. On the iPad, print it from the PDF with Share > Print on the paper shown here. The page picker next to Print lets you print one page on its own."
        />
        {/* Each paper drawn at its own shape, so the right one is easy to pick (2026-12-23). */}
        <ul className="mt-5 grid gap-3 sm:grid-cols-3">
          {MENUS.map((m) => (
            <li key={m.href}>
              <Link href={m.href} className="card flex h-full flex-col gap-4 p-4">
                <span className="print-sheet" style={{ width: m.w, height: m.h }} aria-hidden="true">
                  <i className="is-head" />
                  {Array.from({ length: m.lines }, (_, i) => (
                    <i key={i} style={{ width: `${60 + ((i * 37) % 40)}%` }} />
                  ))}
                </span>
                <span className="flex-1">
                  <span className="block text-[length:var(--fs-emphasis)] font-semibold">
                    <span aria-hidden="true">{m.icon}</span> {m.title}
                  </span>
                  <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">{m.paper}</span>
                </span>
                <span className="btn btn-primary flex min-h-12 items-center justify-center">Open {m.title.toLowerCase()}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </V2Gate>
  );
}
