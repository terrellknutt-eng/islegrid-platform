'use client';

import { useEffect, useState } from 'react';

const LINKS = [
  { href: '/explore', label: 'Explore' },
  { href: '/data', label: 'Datasets' },
  { href: '/intelligence', label: 'Intelligence' },
  { href: '/carnival', label: 'Carnival' },
  { href: '/venues/3d', label: '3D Venues' },
  { href: '/simulation', label: 'Simulation' },
  { href: '/admin', label: 'Admin' },
] as const;

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <svg
        width="13"
        height="13"
        viewBox="0 0 13 13"
        aria-hidden="true"
        className="shrink-0"
      >
        {[1.5, 6.5, 11.5].flatMap((y) =>
          [1.5, 6.5, 11.5].map((x) => (
            <circle
              key={`${x}-${y}`}
              cx={x}
              cy={y}
              r={x === 6.5 && y === 6.5 ? 1.5 : 1.1}
              fill="currentColor"
            />
          )),
        )}
      </svg>
      <span className="text-[13px] font-medium tracking-[0.2em]">
        ISLE GRID
      </span>
    </span>
  );
}

export function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const sections = LINKS.filter((l) => l.href.startsWith('#'))
      .map((l) => document.querySelector(l.href))
      .filter((el): el is Element => el !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(`#${entry.target.id}`);
        }
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) =>
      event.key === 'Escape' && setOpen(false);
    document.documentElement.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.documentElement.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 text-white transition-[background-color,border-color,backdrop-filter] duration-300 ${
        scrolled || open
          ? 'border-b border-white/10 bg-black/75 backdrop-blur-xl'
          : 'border-b border-transparent'
      }`}
    >
      <div className="container-page flex h-16 items-center justify-between">
        <a
          href="#top"
          className="-m-2 p-2"
          aria-label="ISLE GRID — home"
          onClick={() => setOpen(false)}
        >
          <Wordmark />
        </a>
        <nav aria-label="Primary" className="hidden md:block">
          <ul className="flex items-center gap-9">
            {LINKS.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  aria-current={active === link.href ? 'location' : undefined}
                  className={`text-[13px] tracking-[0.01em] transition-colors duration-200 hover:text-white ${
                    active === link.href ? 'text-white' : 'text-neutral-400'
                  }`}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <button
          type="button"
          className="-mr-2 flex h-10 items-center gap-2.5 px-2 text-[13px] md:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Close' : 'Menu'}
          <span aria-hidden="true" className="relative block h-2.5 w-4">
            <span
              className={`absolute left-0 block h-px w-4 bg-current transition-transform duration-300 ${
                open ? 'top-1/2 rotate-45' : 'top-0'
              }`}
            />
            <span
              className={`absolute left-0 block h-px w-4 bg-current transition-transform duration-300 ${
                open ? 'top-1/2 -rotate-45' : 'bottom-0'
              }`}
            />
          </span>
        </button>
      </div>

      <div
        id="mobile-menu"
        className={`fixed inset-x-0 bottom-0 top-16 bg-black transition-opacity duration-300 md:hidden ${
          open ? 'visible opacity-100' : 'invisible opacity-0'
        }`}
      >
        <nav
          aria-label="Mobile"
          className="container-page flex h-full flex-col justify-between pb-10 pt-8"
        >
          <ul>
            {LINKS.map((link, i) => (
              <li key={link.href} className="border-b border-white/10">
                <a
                  href={link.href}
                  onClick={() => setOpen(false)}
                  tabIndex={open ? 0 : -1}
                  className="flex items-baseline justify-between py-5 text-[2rem] font-medium tracking-[-0.03em]"
                >
                  {link.label}
                  <span className="font-mono text-xs text-neutral-600">
                    0{i + 1}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="eyebrow text-neutral-600">
            Caribbean spatial intelligence
          </p>
        </nav>
      </div>
    </header>
  );
}
