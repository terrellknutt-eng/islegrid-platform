'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Wordmark } from './site-header';

export type AppRouteKey =
  | 'home'
  | 'explore'
  | 'data'
  | 'intelligence'
  | 'carnival'
  | 'venues-3d'
  | 'simulation'
  | 'admin';

interface NavItem {
  key: AppRouteKey | 'developers' | 'about';
  href: string;
  label: string;
  shortLabel?: string;
}

const PRIMARY_NAV: readonly NavItem[] = [
  { key: 'explore', href: '/explore', label: 'Explore' },
  { key: 'data', href: '/data', label: 'Datasets' },
  { key: 'intelligence', href: '/intelligence', label: 'Intelligence' },
  { key: 'carnival', href: '/carnival', label: 'Carnival' },
  { key: 'venues-3d', href: '/venues/3d', label: '3D Venues' },
  {
    key: 'simulation',
    href: '/simulation',
    label: 'Simulation (synthetic)',
    shortLabel: 'Simulation',
  },
  { key: 'developers', href: '/#developers', label: 'Developers' },
  { key: 'about', href: '/#about', label: 'About' },
];

interface AppHeaderProps {
  activeRoute: AppRouteKey;
  badge?: string;
}

export function AppHeader({ activeRoute, badge }: AppHeaderProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.documentElement.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.documentElement.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-white/10 bg-black/88 text-white backdrop-blur-xl">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="-m-2 p-2 transition-opacity hover:opacity-80"
              aria-label="ISLE GRID — home"
              onClick={() => setOpen(false)}
            >
              <Wordmark />
            </Link>
            {badge && (
              <span className="border border-white/25 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-300">
                {badge}
              </span>
            )}
          </div>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-5 lg:flex"
          >
            {PRIMARY_NAV.map((item) => {
              const isActive = item.key === activeRoute;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`text-[13px] tracking-[0.01em] transition-colors ${
                    isActive
                      ? 'font-medium text-white underline decoration-white/60 underline-offset-[6px]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {item.shortLabel ?? item.label}
                </Link>
              );
            })}
            <Link
              href="/admin"
              aria-current={activeRoute === 'admin' ? 'page' : undefined}
              className={`border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.1em] transition-colors ${
                activeRoute === 'admin'
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 text-neutral-400 hover:border-white/50 hover:text-white'
              }`}
            >
              Admin
            </Link>
          </nav>

          <button
            type="button"
            className="-mr-2 flex h-10 items-center gap-2.5 px-2 text-[13px] lg:hidden"
            aria-expanded={open}
            aria-controls="app-mobile-drawer"
            onClick={() => setOpen((v) => !v)}
          >
            <span>{open ? 'Close' : 'Menu'}</span>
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
      </header>

      {/* Mobile navigation drawer — sibling of <header> so backdrop-blur does not clip fixed height */}
      {open && (
        <div
          id="app-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 top-16 z-50 overflow-y-auto bg-black text-white lg:hidden"
        >
          <nav
            aria-label="Mobile navigation links"
            className="container-page flex min-h-full flex-col justify-between pb-10 pt-6"
          >
            <ul className="divide-y divide-white/10">
              <li>
                <Link
                  href="/"
                  onClick={() => setOpen(false)}
                  aria-current={activeRoute === 'home' ? 'page' : undefined}
                  className={`flex items-baseline justify-between py-4 text-xl font-medium tracking-[-0.02em] ${
                    activeRoute === 'home' ? 'text-white' : 'text-neutral-300'
                  }`}
                >
                  Home
                  <span className="font-mono text-xs text-neutral-600">00</span>
                </Link>
              </li>
              {PRIMARY_NAV.map((item, i) => {
                const isActive = item.key === activeRoute;
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex items-baseline justify-between py-4 text-xl font-medium tracking-[-0.02em] ${
                        isActive ? 'text-white' : 'text-neutral-300'
                      }`}
                    >
                      {item.label}
                      <span className="font-mono text-xs text-neutral-600">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                    </Link>
                  </li>
                );
              })}
              <li>
                <Link
                  href="/admin"
                  onClick={() => setOpen(false)}
                  aria-current={activeRoute === 'admin' ? 'page' : undefined}
                  className={`flex items-baseline justify-between py-4 text-xl font-medium tracking-[-0.02em] ${
                    activeRoute === 'admin' ? 'text-white' : 'text-neutral-400'
                  }`}
                >
                  Admin (Internal)
                  <span className="font-mono text-xs text-neutral-600">
                    RBAC
                  </span>
                </Link>
              </li>
            </ul>
            <p className="eyebrow pt-8 text-neutral-600">
              ISLE GRID · Caribbean spatial intelligence
            </p>
          </nav>
        </div>
      )}
    </>
  );
}
