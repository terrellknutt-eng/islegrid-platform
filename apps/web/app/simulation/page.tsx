import type { Metadata } from 'next';
import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { SiteFooter } from '@/components/sections';

export const metadata: Metadata = {
  title: 'Route Retired — ISLE GRID',
  description:
    'The public synthetic simulation interface has been retired under ISLE GRID real-data publication policy.',
  robots: { index: false, follow: false },
};

export default function RetiredSimulationPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <AppHeader activeRoute="home" />

      <main id="main" className="container-page pb-28 pt-16 sm:pt-24">
        <div className="max-w-2xl border border-white/15 bg-black p-8 sm:p-10">
          <p className="eyebrow text-neutral-500">
            Retired route · Real-data policy
          </p>
          <h1 className="mt-3 text-[clamp(1.75rem,3.5vw,2.75rem)] font-medium leading-[1.06] tracking-[-0.035em]">
            Public synthetic simulation has been retired.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-neutral-400">
            ISLE GRID publishes source-backed observed and estimated spatial
            analytics only. The synthetic mobility demonstration is no longer
            part of the public website while real measured foot-traffic counts
            remain unavailable.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/intelligence" className="btn btn-light">
              Entertainment intelligence →
            </Link>
            <Link href="/carnival" className="btn btn-outline-dark">
              Carnival intelligence
            </Link>
            <Link href="/venues/3d" className="btn btn-outline-dark">
              3D venue maps
            </Link>
            <Link href="/data" className="btn btn-outline-dark">
              Data explorer
            </Link>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
