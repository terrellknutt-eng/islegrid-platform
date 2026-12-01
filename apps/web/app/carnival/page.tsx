import type { Metadata } from 'next';
import Link from 'next/link';
import { CarnivalWorkspace } from '@/components/carnival/carnival-workspace';
import { SiteFooter } from '@/components/sections';
import { Wordmark } from '@/components/site-header';

export const metadata: Metadata = {
  title: 'Carnival Intelligence — ISLE GRID',
  description:
    'Verified festival spatial intelligence workspace: official road closures, events, commercial catchments, parking, accessibility, sponsorship indicators, and scheduling overlap.',
};

export default function CarnivalPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-black/85 backdrop-blur-xl">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <Link
            href="/"
            className="-m-2 p-2 transition-opacity hover:opacity-80"
            aria-label="ISLE GRID — home"
          >
            <Wordmark />
          </Link>
          <nav
            aria-label="Carnival intelligence navigation"
            className="flex items-center gap-5 text-[13px]"
          >
            <Link
              href="/"
              className="text-neutral-400 transition-colors hover:text-white"
            >
              Overview
            </Link>
            <Link
              href="/explore"
              className="hidden text-neutral-400 transition-colors hover:text-white sm:inline"
            >
              Explore
            </Link>
            <Link
              href="/intelligence"
              className="hidden text-neutral-400 transition-colors hover:text-white sm:inline"
            >
              Entertainment
            </Link>
            <span aria-current="page" className="text-white">
              Carnival
            </span>
            <Link
              href="/simulation"
              className="hidden text-neutral-400 transition-colors hover:text-white md:inline"
            >
              Simulation (synthetic)
            </Link>
          </nav>
        </div>
      </header>

      <main id="main" className="container-page pb-24 pt-10 sm:pt-14">
        <div className="mb-8 border-b border-white/12 pb-8">
          <p className="eyebrow text-neutral-500">
            Festival spatial intelligence · Verified analytical outputs
          </p>
          <h1 className="mt-3 max-w-[22ch] text-[clamp(2rem,4.6vw,3.75rem)] font-medium leading-[1.03] tracking-[-0.04em]">
            Carnival Intelligence.
          </h1>
          <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-400">
            Spatial and commercial intelligence for Caribbean Carnival seasons:
            official closure corridors, historical events, commercial
            catchments, parking, straight-line and road-network accessibility,
            sponsorship reach indicators, and scheduling overlap.
          </p>
        </div>

        <CarnivalWorkspace />
      </main>

      <SiteFooter />
    </div>
  );
}
