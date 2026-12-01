import type { Metadata } from 'next';
import Link from 'next/link';
import { FICTIONAL_DEMO_VENUE } from '@islegrid/maps';
import { SiteFooter } from '@/components/sections';
import { Wordmark } from '@/components/site-header';
import { VenueLayoutViewer } from '@/components/venues/venue-layout-viewer';

export const metadata: Metadata = {
  title: '3D Venue Mapping — ISLE GRID',
  description:
    'Reusable interactive 3D/2D venue layout visualization built with Three.js and MapLibre for ISLE GRID and JamaicaHub.',
};

export default function Venue3DPage() {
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
            aria-label="Venue 3D navigation"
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
            <Link
              href="/intelligence"
              className="text-neutral-400 transition-colors hover:text-white"
            >
              Intelligence
            </Link>
            <Link
              href="/carnival"
              className="hidden text-neutral-400 transition-colors hover:text-white sm:inline"
            >
              Carnival
            </Link>
            <span aria-current="page" className="text-white">
              3D Venues
            </span>
          </nav>
        </div>
      </header>

      <main id="main" className="container-page pb-24 pt-10 sm:pt-14">
        <div className="mb-8 border-b border-white/12 pb-8">
          <p className="eyebrow text-neutral-500">
            Step 16 · Three.js + MapLibre · Fictional Procedural Demo
          </p>
          <h1 className="mt-3 max-w-[22ch] text-[clamp(2rem,4.6vw,3.75rem)] font-medium leading-[1.03] tracking-[-0.04em]">
            3D venue layout mapping.
          </h1>
          <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-400">
            Reusable interactive 3D/2D venue viewer packaged for ISLE GRID and
            JamaicaHub. Supports building extrusions, GLB/glTF models, zones,
            gates, restrooms, parking, emergency exits, accessibility features,
            and optional aggregated crowd density — with automatic 2D SVG
            fallback.
          </p>
        </div>

        <VenueLayoutViewer
          venue={FICTIONAL_DEMO_VENUE}
          theme="islegrid"
          initialMode="3d"
          allowThemeSwitch={true}
        />
      </main>

      <SiteFooter />
    </div>
  );
}
