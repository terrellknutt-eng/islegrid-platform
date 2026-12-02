import type { Metadata } from 'next';
import { AppHeader } from '@/components/app-header';
import { CarnivalWorkspace } from '@/components/carnival/carnival-workspace';
import { SiteFooter } from '@/components/sections';

export const metadata: Metadata = {
  title: 'Carnival Intelligence — ISLE GRID',
  description:
    'Verified festival spatial intelligence workspace: official road closures, events, commercial catchments, parking, accessibility, sponsorship indicators, and scheduling overlap.',
};

export default function CarnivalPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <AppHeader activeRoute="carnival" />

      <main id="main" className="container-page pb-24 pt-10 sm:pt-14">
        <div className="mb-8 border-b border-white/12 pb-8">
          <p className="eyebrow text-neutral-500">
            Festival spatial intelligence · Verified analytical outputs
          </p>
          <h1 className="mt-3 max-w-[22ch] text-[clamp(2rem,4.6vw,3.75rem)] font-medium leading-[1.03] tracking-[-0.04em]">
            Carnival Intelligence.
          </h1>
          <p className="mt-4 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-400">
            Spatial and commercial intelligence for Caribbean Carnival seasons:
            official closure corridors, historical events, commercial
            catchments, parking, straight-line and road-network accessibility,
            sponsorship reach indicators, and scheduling overlap.
          </p>
        </div>

        <CarnivalWorkspace />
      </main>

      <SiteFooter />
    </div>
  );
}
