import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminConsole } from '@/components/admin/admin-console';
import { SiteFooter } from '@/components/sections';
import { Wordmark } from '@/components/site-header';

export const metadata: Metadata = {
  title: 'Internal Data Operations — ISLE GRID',
  description:
    'Role-based internal geospatial data management interface for ISLE GRID.',
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-black/85 backdrop-blur-xl">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="-m-2 p-2 transition-opacity hover:opacity-80"
              aria-label="ISLE GRID — home"
            >
              <Wordmark />
            </Link>
            <span className="border border-white/25 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-300">
              Internal
            </span>
          </div>
          <nav
            aria-label="Internal navigation"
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
          </nav>
        </div>
      </header>

      <main id="main" className="container-page pb-24 pt-10 sm:pt-12">
        <div className="mb-8 border-b border-white/12 pb-6">
          <p className="eyebrow text-neutral-500">
            Internal data management · Role-based access control
          </p>
          <h1 className="mt-3 text-[clamp(1.85rem,4vw,3.25rem)] font-medium leading-[1.04] tracking-[-0.04em]">
            Venue verification, ingestion &amp; publishing.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-neutral-400">
            Manage venues and pin precision, ingest CSV/GeoJSON batches, review
            duplicates and source evidence, monitor data quality, and publish
            approved versions. All permissions are enforced by FastAPI.
          </p>
        </div>

        <AdminConsole />
      </main>

      <SiteFooter />
    </div>
  );
}
