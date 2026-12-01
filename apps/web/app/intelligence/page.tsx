import type { Metadata } from 'next';
import Link from 'next/link';
import { EntertainmentDashboard } from '@/components/intelligence/entertainment-dashboard';
import { SiteFooter } from '@/components/sections';
import { Wordmark } from '@/components/site-header';

export const metadata: Metadata = {
  title: 'Entertainment Intelligence — ISLE GRID',
  description:
    'Jamaica entertainment spatial intelligence dashboard: venue density, event geography, seasonality, genre, ticket price, accessibility and saturation.',
};

export default function IntelligencePage() {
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
            aria-label="Intelligence navigation"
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
              href="/data"
              className="hidden text-neutral-400 transition-colors hover:text-white sm:inline"
            >
              Data Explorer
            </Link>
            <span aria-current="page" className="text-white">
              Intelligence
            </span>
            <Link
              href="/carnival"
              className="text-neutral-400 transition-colors hover:text-white"
            >
              Carnival
            </Link>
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
            Entertainment intelligence · Jamaica · Backend pipeline outputs
          </p>
          <h1 className="mt-3 max-w-[22ch] text-[clamp(2rem,4.6vw,3.75rem)] font-medium leading-[1.03] tracking-[-0.04em]">
            Entertainment spatial intelligence.
          </h1>
          <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-400">
            Consumes pre-computed EPSG:3448 spatial outputs directly from the
            ISLE GRID intelligence pipeline: parish and H3 venue density, DBSCAN
            clusters, seasonality, genre profiles, ticket prices, accessibility,
            and daily listing saturation.
          </p>
        </div>

        <EntertainmentDashboard />
      </main>

      <SiteFooter />
    </div>
  );
}
