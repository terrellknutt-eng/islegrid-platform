import type { Metadata } from 'next';
import { AppHeader } from '@/components/app-header';
import { SiteFooter } from '@/components/sections';
import { SimulationDashboard } from '@/components/simulation/simulation-dashboard';

export const metadata: Metadata = {
  title: 'Mobility Simulation (Synthetic) — ISLE GRID',
  description:
    'Synthetic discrete-event foot-traffic and mobility simulation explorer: invented demo site flows, H3 person-minutes, gate queues, parking occupancy, and parade band progression.',
};

export default function SimulationPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <AppHeader activeRoute="simulation" badge="Synthetic" />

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
