import type { Metadata } from 'next';
import { AppHeader } from '@/components/app-header';
import { SiteFooter } from '@/components/sections';
import { Venue3DExplorer } from '@/components/venues/venue-3d-explorer';

export const metadata: Metadata = {
  title: '3D Venue Layouts — ISLE GRID',
  description:
    'Verified 3D and 2D venue layout explorer powered by Three.js, MapLibre, and the ISLE GRID /v1/venues API.',
};

export default function Venue3DPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <AppHeader activeRoute="venues-3d" />

      <main id="main" className="container-page pb-24 pt-10 sm:pt-12">
        <div className="mb-8 flex flex-col justify-between gap-4 border-b border-white/12 pb-6 lg:flex-row lg:items-end">
          <div>
            <p className="eyebrow text-neutral-500">
              Architectural 3D venue maps · OpenStreetMap ODbL 1.0 · Jamaica
            </p>
            <h1 className="mt-2.5 text-[clamp(2rem,4.2vw,3.25rem)] font-medium leading-[1.03] tracking-[-0.04em]">
              Isometric 3D venue mapping.
            </h1>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-neutral-400 lg:text-right">
            Interactive isometric exteriors built from licensed building
            footprints and surrounding streets, with configurable client
            branding and disclosed estimated heights.
          </p>
        </div>

        <Venue3DExplorer />
      </main>

      <SiteFooter />
    </div>
  );
}
