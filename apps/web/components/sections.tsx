import Link from 'next/link';
import { Wordmark } from './site-header';

export function SiteFooter() {
  const links = [
    { label: 'Home', href: '/' },
    { label: 'Party Map', href: '/venues/3d' },
  ];
  return (
    <footer className="bg-black text-white">
      <div className="container-page border-t border-white/12 pb-10 pt-14">
        <div className="flex flex-col gap-10 md:flex-row md:items-start md:justify-between">
          <div>
            <Wordmark />
            <p className="mt-4 max-w-xs text-sm text-neutral-500">
              Jamaica parties, mapped.
            </p>
          </div>
          <nav aria-label="Footer">
            <ul className="grid grid-cols-2 gap-x-12 gap-y-3 sm:flex sm:flex-wrap sm:gap-8">
              {links.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="text-sm text-neutral-400 transition-colors hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="mt-16 flex flex-col gap-3 border-t border-white/12 pt-6 text-xs leading-relaxed text-neutral-600 md:flex-row md:justify-between">
          <p>© 2026 ISLE GRID. All rights reserved.</p>
          <p className="max-w-xl md:text-right">
            Island boundaries: Natural Earth 1:10m Admin 0 map units, public
            domain. Generalised for display; not for navigation or legal use.
          </p>
        </div>
      </div>
    </footer>
  );
}
