import Link from 'next/link';
import { Hero } from '@/components/hero';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/sections';

// Mapping branch home: the party / venue mapping product only.
const FEATURES = [
  {
    title: 'Operators: upload your map',
    body: 'Event operators signed in on JamaicaHub add their own layout of the party: stages, bars, toilets, gates. Published layouts are versioned and labelled as organizer-provided.',
    status: 'Next to build',
  },
  {
    title: 'Operators: track every gate',
    body: 'Live scanned-ticket admissions per gate, in 15-minute intervals, from the JamaicaHub door scanner. Admissions, not a crowd estimate.',
    status: 'Next to build',
  },
  {
    title: 'Guests: 3D party map',
    body: 'Ticket holders see the venue in 3D with the organizer’s layout on top, and a route to where they want to go.',
    status: 'Exterior 3D live',
  },
  {
    title: 'Guests: find your friends',
    body: 'Opt in with one tap, join your crew by code, and see only your crew on the map. Sharing ends automatically after the event.',
    status: 'Next to build',
  },
] as const;

export default function Home() {
  return (
    <div className="min-h-screen bg-black text-white">
      <SiteHeader />
      <main id="main">
        <Hero />
        <section
          id="features"
          className="container-page scroll-mt-16 pb-24 pt-20"
        >
          <p className="eyebrow text-neutral-500">ISLE GRID · Party mapping</p>
          <h1 className="mt-3 max-w-3xl text-[clamp(2.2rem,5vw,3.75rem)] font-medium leading-[1.02] tracking-[-0.04em]">
            The party, mapped.
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-neutral-400">
            One map for organizers and guests: the operator’s layout, live gate
            admissions, a 3D view of the venue and finding your friends inside.
          </p>
          <Link
            href="/venues/3d"
            className="mt-8 inline-flex border border-white px-5 py-3 text-sm font-medium transition-colors hover:bg-white hover:text-black"
          >
            Open the 3D party map →
          </Link>
          <ul className="mt-14 grid gap-px border border-white/12 bg-white/12 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <li key={f.title} className="bg-black p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-neutral-500">
                  {f.status}
                </p>
                <h2 className="mt-2 text-lg font-medium tracking-[-0.02em]">
                  {f.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-neutral-400">
                  {f.body}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
