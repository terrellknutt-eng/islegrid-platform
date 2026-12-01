import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteFooter } from '@/components/sections';
import { SimulationDashboard } from '@/components/simulation/simulation-dashboard';
import { Wordmark } from '@/components/site-header';

export const metadata: Metadata = {
  title: 'Mobility Simulation (Synthetic) — ISLE GRID',
  description:
    'Synthetic discrete-event foot-traffic and mobility simulation explorer: invented demo site flows, H3 person-minutes, gate queues, parking occupancy, and parade band progression.',
};

export default function SimulationPage() {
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
            aria-label="Simulation navigation"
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
              Intelligence
            </Link>
            <Link
              href="/carnival"
              className="hidden text-neutral-400 transition-colors hover:text-white md:inline"
            >
              Carnival
            </Link>
            <span aria-current="page" className="text-white">
              Simulation (synthetic)
            </span>
          </nav>
        </div>
      </header>

      <main id="main" className="container-page pb-24 pt-10 sm:pt-14">
        <div className="mb-8 border-b border-white/12 pb-8">
          <p className="eyebrow text-neutral-500">
            Synthetic mobility engine · Invented demo site · Discrete-event
            outputs
          </p>
          <h1 className="mt-3 max-w-[22ch] text-[clamp(2rem,4.6vw,3.75rem)] font-medium leading-[1.03] tracking-[-0.04em]">
            Synthetic Mobility Simulation.
          </h1>
          <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-400">
            Interactive replay of synthetic arrivals, gate queues, parking lot
            occupancy, H3 person-minutes, path traversals, and parade band
            progression generated on an invented coordinate grid.
          </p>
        </div>

        <SimulationDashboard />
      </main>

      <SiteFooter />
    </div>
  );
}
