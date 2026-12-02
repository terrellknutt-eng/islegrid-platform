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

      <main id="main" className="container-page pb-24 pt-10 sm:pt-14">
        <div className="mb-8 border-b border-white/12 pb-8">
          <p className="eyebrow text-neutral-500">
            Verified venue geometry · Three.js + MapLibre · /v1/venues
          </p>
          <h1 className="mt-3 max-w-[22ch] text-[clamp(2rem,4.6vw,3.75rem)] font-medium leading-[1.03] tracking-[-0.04em]">
            3D venue layout mapping.
          </h1>
          <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-400">
            Interactive 3D/2D venue viewer backed strictly by approved records
            from the ISLE GRID Spatial API. Venues without operator-approved
            interior plans display their verified 2D metadata and required
            evidence criteria.
          </p>
        </div>

        <Venue3DExplorer />
      </main>

      <SiteFooter />
    </div>
  );
}
