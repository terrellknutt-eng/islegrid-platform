import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteFooter } from '@/components/sections';
import { Wordmark } from '@/components/site-header';
import { DataWorkbench } from '@/components/workbench/data-workbench';

export const metadata: Metadata = {
  title: 'Geospatial Data Explorer — ISLE GRID',
  description:
    'Interactive MapLibre GL JS, deck.gl and Apache ECharts geospatial workbench for Caribbean datasets with full provenance and licensing.',
};

export default function DataExplorerPage() {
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
            aria-label="Data explorer navigation"
            className="flex items-center gap-6"
          >
            <Link
              href="/"
              className="text-[13px] text-neutral-400 transition-colors hover:text-white"
            >
              Overview
            </Link>
            <Link
              href="/explore"
              className="text-[13px] text-neutral-400 transition-colors hover:text-white"
            >
              Country Explorer
            </Link>
            <span
              aria-current="page"
              className="text-[13px] text-white"
            >
              Data Explorer
            </span>
          </nav>
        </div>
      </header>

      <main id="main" className="container-page pb-24 pt-10 sm:pt-14">
        <div className="mb-8 border-b border-white/12 pb-8">
          <p className="eyebrow text-neutral-500">
            Geospatial data explorer · MapLibre · deck.gl · ECharts
          </p>
          <h1 className="mt-3 max-w-[22ch] text-[clamp(2rem,4.6vw,3.75rem)] font-medium leading-[1.03] tracking-[-0.04em]">
            Explore, analyze and export Caribbean spatial data.
          </h1>
          <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-400">
            Restrained monochrome basemap backed by licensed Natural Earth 1:10m
            boundaries. Every layer discloses its source, license, collection
            date, coverage, methodology and provenance classification.
          </p>
        </div>

        <DataWorkbench />
      </main>

      <SiteFooter />
    </div>
  );
}
