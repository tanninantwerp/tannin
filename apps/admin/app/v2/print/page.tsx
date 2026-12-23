import Link from 'next/link';
import { V2Gate } from '@/components/v2/V2Gate';
import { PageHead } from '@/components/v2/ui';

const MENUS = [
  { href: '/print/food', title: 'Food menu', paper: 'A4 landscape, fold to A5', icon: '🍽' },
  { href: '/print/night', title: 'Afterhours menu', paper: 'A4 landscape, fold in half', icon: '🌙' },
  { href: '/print/wine', title: 'Wine list', paper: 'A4 portrait, by section', icon: '🍷' },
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
        <ul className="mt-5 grid gap-3">
          {MENUS.map((m) => (
            <li key={m.href}>
              <Link href={m.href} className="card flex min-h-16 items-center gap-4 px-4 py-3">
                <span className="text-2xl" aria-hidden="true">
                  {m.icon}
                </span>
                <span className="flex-1">
                  <span className="block text-[length:var(--fs-emphasis)] font-semibold">{m.title}</span>
                  <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">{m.paper}</span>
                </span>
                <span aria-hidden="true" className="text-[var(--text-muted)]">
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </V2Gate>
  );
}
