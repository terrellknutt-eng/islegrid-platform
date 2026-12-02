import Link from 'next/link';
import {
  ContourIllustration,
  DensityIllustration,
  FlowIllustration,
} from './illustrations';
import { SectionHeading } from './section-heading';
import { Wordmark } from './site-header';
import {
  GEO_PROVENANCE,
  LISTED_TERRITORIES,
  getTerritory,
} from '@/lib/geo/caribbean';

export function FactStrip() {
  const facts = [
    {
      term: 'Coverage',
      value: String(LISTED_TERRITORIES.length),
      note: 'Island countries and territories',
    },
    {
      term: 'Geometry',
      value: '1:10m',
      note: 'Natural Earth boundaries, generalised for display',
    },
    { term: 'Reference', value: 'EPSG:4326', note: 'WGS 84, longitude first' },
    {
      term: 'Provenance',
      value: '3 classes',
      note: 'Observed, estimated and synthetic — never mixed',
    },
  ];
  return (
    <section aria-label="Platform facts" className="bg-black text-white">
      <div className="container-page pb-24 pt-20 sm:pb-32 lg:pt-28">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-12 lg:grid-cols-4 lg:gap-x-8">
          {facts.map((fact) => (
            <div key={fact.term} className="border-t border-white/12 pt-5">
              <dt className="eyebrow text-neutral-500">{fact.term}</dt>
              <dd className="mt-5">
                <span className="block text-[clamp(1.75rem,3.2vw,2.75rem)] font-medium leading-none tracking-[-0.03em]">
                  {fact.value}
                </span>
                <span className="mt-3 block max-w-[16rem] text-sm leading-snug text-neutral-500">
                  {fact.note}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const DATASETS = [
  {
    name: 'Administrative boundaries',
    kind: 'Observed',
    geometry: 'Polygon',
    format: 'GeoJSON',
    status: 'Reference',
  },
  {
    name: 'Coastlines and bathymetry',
    kind: 'Observed',
    geometry: 'Line · Raster',
    format: 'GeoJSON · COG',
    status: 'In development',
  },
  {
    name: 'Elevation and terrain',
    kind: 'Observed',
    geometry: 'Raster',
    format: 'COG',
    status: 'In development',
  },
  {
    name: 'Land cover and land use',
    kind: 'Estimated',
    geometry: 'Raster',
    format: 'COG',
    status: 'In development',
  },
  {
    name: 'Population distribution',
    kind: 'Estimated',
    geometry: 'Grid',
    format: 'COG · Parquet',
    status: 'In development',
  },
  {
    name: 'Places, venues and events',
    kind: 'Observed',
    geometry: 'Point',
    format: 'GeoParquet',
    status: 'In development',
  },
  {
    name: 'Road, port and air networks',
    kind: 'Observed',
    geometry: 'Line · Point',
    format: 'GeoParquet',
    status: 'In development',
  },
  {
    name: 'Climate and hazard exposure',
    kind: 'Estimated',
    geometry: 'Raster',
    format: 'COG · NetCDF',
    status: 'In development',
  },
];

const PROVENANCE = [
  {
    kind: 'Observed',
    text: 'Directly measured or recorded. Ships with source, licence, observation time and CRS.',
  },
  {
    kind: 'Estimated',
    text: 'Inferred, interpolated or modelled. Ships with lineage, method and uncertainty where applicable.',
  },
  {
    kind: 'Synthetic',
    text: 'Generated for testing and demonstration. Always visibly labelled; never presented as observation.',
  },
];

export function Datasets() {
  return (
    <section id="datasets" className="scroll-mt-16 bg-white text-black">
      <div className="container-page section-pad">
        <SectionHeading
          tone="light"
          index="02"
          label="Spatial datasets"
          title="Layers built for analysis, with provenance on every feature."
          body="A consistent catalogue of Caribbean geography. Every dataset declares exactly one provenance class, its source, licence and coordinate reference."
        />

        <div className="mt-16 lg:mt-24 lg:grid lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-9 lg:col-start-4">
            <details open className="group border-y border-black">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left [&::-webkit-details-marker]:hidden">
                <div>
                  <span className="eyebrow block text-neutral-500">
                    Layer catalogue · {DATASETS.length} layers
                  </span>
                  <span className="mt-1 block text-base font-medium tracking-[-0.01em] text-black">
                    Administrative boundaries, roads, venues &amp; thematic
                    layers
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center gap-2 border border-black/25 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-black transition-colors group-hover:border-black">
                  <span className="group-open:hidden">Show layers +</span>
                  <span className="hidden group-open:inline">
                    Hide layers −
                  </span>
                </span>
              </summary>

              <div className="pb-4 pt-2">
                <div className="hidden grid-cols-12 gap-6 border-b border-black pb-3 sm:grid">
                  <span className="eyebrow col-span-5 text-neutral-500">
                    Layer
                  </span>
                  <span className="eyebrow col-span-2 text-neutral-500">
                    Provenance
                  </span>
                  <span className="eyebrow col-span-3 text-neutral-500">
                    Geometry · Format
                  </span>
                  <span className="eyebrow col-span-2 text-right text-neutral-500">
                    Status
                  </span>
                </div>
                <ul className="border-t border-black sm:border-t-0">
                  {DATASETS.map((d, i) => (
                    <li
                      key={d.name}
                      className="grid grid-cols-12 items-baseline gap-x-6 gap-y-1.5 border-b border-black/12 py-4 last:border-b-0"
                    >
                      <span className="col-span-12 flex items-baseline gap-4 text-[1.0625rem] tracking-[-0.01em] sm:col-span-5">
                        <span className="font-mono text-xs tabular-nums text-neutral-400">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        {d.name}
                      </span>
                      <span className="col-span-4 pl-9 text-sm text-neutral-700 sm:col-span-2 sm:pl-0">
                        {d.kind}
                      </span>
                      <span className="col-span-8 font-mono text-xs text-neutral-500 sm:col-span-3">
                        {d.geometry} · {d.format}
                      </span>
                      <span className="col-span-12 pl-9 text-sm sm:col-span-2 sm:pl-0 sm:text-right">
                        <span
                          className={
                            d.status === 'Reference'
                              ? 'text-black'
                              : 'text-neutral-400'
                          }
                        >
                          {d.status}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </details>

            <div className="mt-10 pt-2">
              <Link
                href="/data"
                className="inline-flex h-11 items-center gap-2.5 border border-black bg-black px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
              >
                Open geospatial data explorer
                <span aria-hidden="true">→</span>
              </Link>
            </div>

            <div className="mt-16 grid gap-10 sm:grid-cols-3 sm:gap-8">
              {PROVENANCE.map((p) => (
                <div key={p.kind}>
                  <p className="flex items-center gap-3 text-[0.9375rem] font-medium">
                    <ProvenanceGlyph kind={p.kind} />
                    {p.kind}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-neutral-600">
                    {p.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function ProvenanceGlyph({ kind }: { kind: string }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      {kind === 'Observed' && (
        <circle cx="5" cy="5" r="4" fill="currentColor" />
      )}
      {kind === 'Estimated' && (
        <circle
          cx="5"
          cy="5"
          r="3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
      )}
      {kind === 'Synthetic' && (
        <circle
          cx="5"
          cy="5"
          r="3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="1.6 1.4"
        />
      )}
    </svg>
  );
}

const INTELLIGENCE = [
  {
    id: 'entertainment',
    title: 'Entertainment intelligence',
    body: 'Where culture happens across the islands — venues, festivals and events, and the audiences and seasons that shape them.',
    points: [
      'Venue and event geography',
      'Seasonal demand patterns',
      'Catchment and audience reach',
    ],
    Illustration: DensityIllustration,
  },
  {
    id: 'mobility',
    title: 'Mobility intelligence',
    body: 'How people and goods move between and within islands — roads, ports, airports and ferry routes as one connected network.',
    points: [
      'Network accessibility',
      'Inter-island connectivity',
      'Travel-time surfaces',
    ],
    Illustration: FlowIllustration,
  },
  {
    id: 'environmental',
    title: 'Environmental intelligence',
    body: 'The physical context of every decision — terrain, coastlines, heat, rainfall and exposure to hazards across the region.',
    points: [
      'Terrain and coastal change',
      'Climate and heat indicators',
      'Hazard exposure',
    ],
    Illustration: ContourIllustration,
  },
];

export function Intelligence() {
  return (
    <section id="intelligence" className="scroll-mt-16 bg-white text-black">
      <div className="container-page section-pad border-t border-black/12">
        <SectionHeading
          tone="light"
          index="03"
          label="Intelligence"
          title="From geography to decisions."
          body="Thematic intelligence products built on the same spatial foundation, for operators, investors, governments and researchers."
        />

        {/* Scannable workspace directory */}
        <ul className="mt-12 divide-y divide-black/12 border-y border-black/12">
          {[
            {
              href: '/venues/3d',
              title: 'Venue atlas & 3D layouts',
              meta: 'Isometric OSM exteriors · JamaicaHub embed-ready',
            },
            {
              href: '/intelligence',
              title: 'Entertainment intelligence',
              meta: 'Venue density · seasonality · accessibility · saturation',
            },
            {
              href: '/carnival',
              title: 'Carnival intelligence',
              meta: 'Official road closures · catchments · parking · overlap',
            },
            {
              href: '/simulation',
              title: 'Mobility simulation (synthetic)',
              meta: 'Discrete-event flows · gate queues · parade progression',
            },
            {
              href: '/data',
              title: 'Geospatial data explorer',
              meta: 'Observed boundaries · filters · provenance · exports',
            },
          ].map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="group flex items-center justify-between gap-4 py-4 transition-colors hover:bg-black/[0.025]"
              >
                <div className="min-w-0">
                  <span className="block text-[0.9375rem] font-medium tracking-[-0.01em] text-black">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block font-mono text-[11px] text-neutral-500">
                    {item.meta}
                  </span>
                </div>
                <span
                  aria-hidden="true"
                  className="shrink-0 font-mono text-sm text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-black"
                >
                  ↗
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="mt-16 grid gap-16 md:grid-cols-3 md:gap-8 lg:mt-20">
          {INTELLIGENCE.map(({ id, title, body, points, Illustration }, i) => (
            <article key={id} className="border-t border-black pt-6">
              <p className="font-mono text-xs tabular-nums text-neutral-400">
                03.{i + 1}
              </p>
              <figure className="mt-8 text-black">
                <Illustration />
                <figcaption className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-400">
                  Illustration — not data
                </figcaption>
              </figure>
              <h3 className="mt-10 text-[1.5rem] font-medium leading-tight tracking-[-0.025em]">
                {title}
              </h3>
              <p className="mt-4 text-[0.9375rem] leading-relaxed text-neutral-600">
                {body}
              </p>
              <ul className="mt-6 border-t border-black/12">
                {points.map((point) => (
                  <li
                    key={point}
                    className="border-b border-black/12 py-3 text-sm text-neutral-800"
                  >
                    {point}
                  </li>
                ))}
              </ul>
              {id === 'entertainment' && (
                <div className="mt-6 flex flex-wrap gap-5">
                  <Link
                    href="/intelligence"
                    className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-black underline underline-offset-4 hover:text-neutral-600"
                  >
                    Open dashboard →
                  </Link>
                  <Link
                    href="/carnival"
                    className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-neutral-600 underline underline-offset-4 hover:text-black"
                  >
                    Carnival workspace →
                  </Link>
                  <Link
                    href="/venues/3d"
                    className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-neutral-600 underline underline-offset-4 hover:text-black"
                  >
                    3D venue layouts →
                  </Link>
                </div>
              )}
              {id === 'mobility' && (
                <div className="mt-6 flex flex-wrap gap-5">
                  <Link
                    href="/simulation"
                    className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-black underline underline-offset-4 hover:text-neutral-600"
                  >
                    Simulation (synthetic) →
                  </Link>
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function CodeSample() {
  const jm = getTerritory('JAM');
  const response: [string, string][] = jm
    ? [
        ['id', `"${jm.id}"`],
        ['iso', `"${jm.iso}"`],
        ['name', `"${jm.name}"`],
        ['centroid', `[${jm.centroid[0]}, ${jm.centroid[1]}]`],
        ['area_km2', String(jm.areaKm2)],
        ['crs', `"${GEO_PROVENANCE.crs}"`],
        ['data_kind', `"${GEO_PROVENANCE.data_kind}"`],
        ['source', '"Natural Earth 1:10m"'],
        ['license', '"Public domain"'],
      ]
    : [];
  return (
    <figure className="border border-white/15">
      <div className="flex items-center justify-between border-b border-white/15 px-5 py-3">
        <span className="font-mono text-xs text-neutral-300">
          <span className="text-neutral-500">GET</span> /v1/territories/JM
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
          Preview
        </span>
      </div>
      <pre className="overflow-x-auto px-5 py-6 font-mono text-[12.5px] leading-[1.8] sm:text-[13px]">
        <code>
          <span className="text-neutral-600">{'{'}</span>
          {'\n'}
          {response.map(([key, value], i) => (
            <span key={key}>
              {'  '}
              <span className="text-neutral-200">&quot;{key}&quot;</span>
              <span className="text-neutral-600">: </span>
              <span
                className={
                  key === 'data_kind' ? 'text-white' : 'text-neutral-400'
                }
              >
                {value}
              </span>
              <span className="text-neutral-600">
                {i < response.length - 1 ? ',' : ''}
              </span>
              {'\n'}
            </span>
          ))}
          <span className="text-neutral-600">{'}'}</span>
        </code>
      </pre>
      <figcaption className="border-t border-white/15 px-5 py-3 text-xs leading-relaxed text-neutral-500">
        Planned interface, shown for illustration. Values are computed from the
        boundary data on this page.
      </figcaption>
    </figure>
  );
}

export function Developers() {
  const specs = [
    ['Formats', 'GeoJSON, JSON, GeoParquet'],
    ['Coordinates', 'EPSG:4326, [longitude, latitude]'],
    ['Provenance', 'data_kind, source and licence on every response'],
    ['SDK', 'Typed TypeScript client'],
  ];
  return (
    <section id="developers" className="scroll-mt-16 bg-black text-white">
      <div className="container-page section-pad">
        <SectionHeading
          index="04"
          label="Developer API"
          title="One API for Caribbean geography."
          body="Query territories, boundaries and intelligence layers through a predictable REST interface. Designed for analysts and engineers who need provenance they can verify."
        />
        <div className="mt-16 grid gap-14 lg:mt-24 lg:grid-cols-12 lg:gap-8">
          <dl className="lg:col-span-4 lg:col-start-4">
            {specs.map(([term, value]) => (
              <div key={term} className="border-t border-white/12 py-5">
                <dt className="eyebrow text-neutral-500">{term}</dt>
                <dd className="mt-2 text-[0.9375rem] text-neutral-200">
                  {value}
                </dd>
              </div>
            ))}
            <p className="border-t border-white/12 pt-5 text-sm leading-relaxed text-neutral-500">
              The API is in private development. Access will open to developers
              in stages.
            </p>
          </dl>
          <div className="lg:col-span-5">
            <CodeSample />
          </div>
        </div>
      </div>
    </section>
  );
}

export function About() {
  const principles = [
    [
      'Independent',
      'Built in and for the Caribbean, without allegiance to any single government, vendor or platform.',
    ],
    [
      'Rigorous',
      'Every figure carries its source, method and provenance class. Estimates are never presented as observations.',
    ],
    [
      'Regional',
      'One consistent spatial record across languages, currencies and jurisdictions — from the Bahamas to Trinidad.',
    ],
  ];
  return (
    <section id="about" className="scroll-mt-16 bg-black text-white">
      <div className="container-page section-pad border-t border-white/12">
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
          <p className="eyebrow text-neutral-500 lg:col-span-3 lg:pt-4">
            <span className="tabular-nums">05</span>
            <span className="mx-3 opacity-50">—</span>About
          </p>
          <p className="text-[clamp(1.75rem,3.6vw,3.25rem)] font-medium leading-[1.12] tracking-[-0.035em] lg:col-span-9">
            ISLE GRID is an independent Caribbean geospatial intelligence
            company.{' '}
            <span className="text-neutral-500">
              We measure the region carefully, so that the people who invest in
              it, govern it and live in it can see it clearly.
            </span>
          </p>
        </div>
        <div className="mt-20 grid gap-10 sm:grid-cols-3 sm:gap-8 lg:mt-28 lg:grid-cols-12">
          {principles.map(([title, text], i) => (
            <div
              key={title}
              className={`border-t border-white/12 pt-5 lg:col-span-3 ${i === 0 ? 'lg:col-start-4' : ''}`}
            >
              <p className="text-[0.9375rem] font-medium">{title}</p>
              <p className="mt-3 text-sm leading-relaxed text-neutral-500">
                {text}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function SiteFooter() {
  const links = [
    { label: 'Explore', href: '/explore' },
    { label: 'Datasets', href: '/data' },
    { label: 'Intelligence', href: '/intelligence' },
    { label: 'Carnival', href: '/carnival' },
    { label: '3D Venues', href: '/venues/3d' },
    { label: 'Simulation (synthetic)', href: '/simulation' },
    { label: 'Developers', href: '/#developers' },
    { label: 'About', href: '/#about' },
    { label: 'Admin', href: '/admin' },
  ];
  return (
    <footer className="bg-black text-white">
      <div className="container-page border-t border-white/12 pb-10 pt-14">
        <div className="flex flex-col gap-10 md:flex-row md:items-start md:justify-between">
          <div>
            <Wordmark />
            <p className="mt-4 max-w-xs text-sm text-neutral-500">
              The Caribbean, quantified.
            </p>
          </div>
          <nav aria-label="Footer">
            <ul className="grid grid-cols-2 gap-x-12 gap-y-3 sm:flex sm:flex-wrap sm:gap-8">
              {links.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="text-sm text-neutral-400 transition-colors hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="mt-16 flex flex-col gap-3 border-t border-white/12 pt-6 text-xs leading-relaxed text-neutral-600 md:flex-row md:justify-between">
          <p>© 2026 ISLE GRID. All rights reserved.</p>
          <p className="max-w-xl md:text-right">
            Island boundaries: Natural Earth 1:10m Admin 0 map units, public
            domain. Generalised for display; not for navigation or legal use.
          </p>
        </div>
      </div>
    </footer>
  );
}
