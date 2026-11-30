import type { Metadata } from 'next';
import Link from 'next/link';
import { CountryExplorerWorkspace } from '@/components/explorer/country-explorer-workspace';
import { SiteFooter } from '@/components/sections';
import { Wordmark } from '@/components/site-header';
import { resolveExplorerCountryId } from '@/lib/explorer/config';

export const metadata: Metadata = {
  title: 'Country Explorer — ISLE GRID',
  description:
    'Interactive Caribbean country explorer with licensed 1:10m boundaries, coverage metadata, maps and dataset availability.',
};

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ country?: string }>;
}) {
  const params = await searchParams;
  const initialCountryId = resolveExplorerCountryId(params.country) ?? 'JAM';

  return (
    <div className="min-h-screen bg-black text-white">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-black/80 backdrop-blur-xl">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <Link
            href="/"
            className="-m-2 p-2 transition-opacity hover:opacity-80"
            aria-label="ISLE GRID — home"
          >
            <Wordmark />
          </Link>
          <nav
            aria-label="Explorer navigation"
            className="flex items-center gap-6"
          >
            <Link
              href="/"
              className="text-[13px] text-neutral-400 transition-colors hover:text-white"
            >
              ← Overview
            </Link>
            <Link
              href="/data"
              className="text-[13px] text-neutral-400 transition-colors hover:text-white"
            >
              Data Explorer
            </Link>
            <Link
              href="/#developers"
              className="hidden text-[13px] text-neutral-400 transition-colors hover:text-white sm:inline"
            >
              Developers
            </Link>
          </nav>
        </div>
      </header>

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
          <CountryExplorerWorkspace
            initialCountryId={initialCountryId}
            syncUrl
          />
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
