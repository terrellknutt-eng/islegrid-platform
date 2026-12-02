import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AppHeader } from '@/components/app-header';
import { CountryExplorerRoute } from '@/components/explorer/country-explorer-route';
import { SiteFooter } from '@/components/sections';

export const metadata: Metadata = {
  title: 'Country Explorer — ISLE GRID',
  description:
    'Interactive Caribbean country explorer with licensed 1:10m boundaries, coverage metadata, maps and dataset availability.',
};

export default function ExplorePage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <AppHeader activeRoute="explore" />

      <main id="main" className="container-page pb-24 pt-12 sm:pt-16">
        <div className="border-b border-white/12 pb-10">
          <p className="eyebrow text-neutral-500">
            Caribbean country explorer · 9 markets
          </p>
          <h1 className="mt-4 max-w-[18ch] text-[clamp(2.25rem,5.5vw,4.5rem)] font-medium leading-[1.02] tracking-[-0.04em]">
            Explore the region by country.
          </h1>
          <p className="mt-5 max-w-2xl text-[1.0625rem] leading-relaxed text-neutral-400">
            Licensed Natural Earth 1:10m boundaries, geographic coverage and
            dataset availability across nine Caribbean markets. Jamaica is the
            active pilot market; additional countries are clearly marked as
            coming soon.
          </p>
        </div>

        <div className="mt-12">
          <Suspense fallback={<p role="status">Loading country explorer…</p>}>
            <CountryExplorerRoute />
          </Suspense>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
