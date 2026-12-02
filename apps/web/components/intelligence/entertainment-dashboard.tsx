'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  createIntelligenceClient,
  type EntertainmentIntelligenceResponse,
  type IntelligenceViewId,
} from '@islegrid/sdk';
import { API_BASE_URL } from '@/lib/api-config';
import { CollapsiblePanel } from '@/components/collapsible-panel';
import { FilterChipsBar, type FilterChip } from '@/components/ui/filter-chips';
import { SubTabs } from '@/components/ui/sub-tabs';

const IntelligenceMap = dynamic(
  () => import('./intelligence-map').then((m) => m.IntelligenceMap),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="h-[480px] border border-white/12 bg-neutral-950 motion-safe:animate-pulse"
      />
    ),
  },
);

const IntelligenceCharts = dynamic(
  () => import('./intelligence-charts').then((m) => m.IntelligenceCharts),
  { ssr: false },
);

const VIEWS: readonly { id: IntelligenceViewId; label: string }[] = [
  { id: 'density', label: 'Venue Density' },
  { id: 'events', label: 'Event Geography' },
  { id: 'seasonality', label: 'Seasonality' },
  { id: 'genre', label: 'Genre' },
  { id: 'price', label: 'Ticket Price' },
  { id: 'accessibility', label: 'Accessibility' },
  { id: 'saturation', label: 'Saturation' },
];

const nf = new Intl.NumberFormat('en-US');

export function EntertainmentDashboard() {
  const client = useMemo(() => createIntelligenceClient(API_BASE_URL), []);

  const [activeView, setActiveView] = useState<IntelligenceViewId>('density');
  const [selectedParish, setSelectedParish] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [tableTab, setTableTab] = useState<'parishes' | 'venues'>('parishes');
  const [workspaceTab, setWorkspaceTab] = useState<'map' | 'charts' | 'tables'>(
    'map',
  );
  const [reloadSeq, setReloadSeq] = useState(0);

  const [data, setData] = useState<EntertainmentIntelligenceResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function fetchData() {
      setLoading(true);
      setError(null);
      try {
        const res = await client.getJamaicaEntertainment({
          parish: selectedParish,
          dateFrom: dateFrom || null,
          dateTo: dateTo || null,
          signal: controller.signal,
        });
        if (!active) return;
        setData(res);
        setLoading(false);
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load Entertainment Intelligence API.',
        );
        setLoading(false);
      }
    }

    void fetchData();
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, selectedParish, dateFrom, dateTo, reloadSeq]);

  const handleResetFilters = useCallback(() => {
    setSelectedParish(null);
    setDateFrom('');
    setDateTo('');
  }, []);

  const activeChips = useMemo<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    if (selectedParish) {
      chips.push({
        id: 'parish',
        label: 'Parish',
        value: selectedParish,
        onRemove: () => setSelectedParish(null),
      });
    }
    if (dateFrom) {
      chips.push({
        id: 'date-from',
        label: 'From',
        value: dateFrom,
        onRemove: () => setDateFrom(''),
      });
    }
    if (dateTo) {
      chips.push({
        id: 'date-to',
        label: 'To',
        value: dateTo,
        onRemove: () => setDateTo(''),
      });
    }
    return chips;
  }, [selectedParish, dateFrom, dateTo]);

  if (error && !data) {
    return (
      <div role="alert" className="border border-white/25 bg-black p-6 sm:p-8">
        <p className="eyebrow text-neutral-400">Backend API unavailable</p>
        <p className="mt-3 text-lg font-medium text-white">
          Unable to load Entertainment Intelligence outputs from FastAPI.
        </p>
        <p className="mt-2 font-mono text-xs text-neutral-400">{error}</p>
        <p className="mt-3 text-xs text-neutral-500">
          Ensure the FastAPI service is running at <code>{API_BASE_URL}</code>{' '}
          and approved verified pipeline outputs exist (
          <code>npm run intelligence:jamaica</code>).
        </p>
        <button
          type="button"
          onClick={() => setReloadSeq((s) => s + 1)}
          className="btn btn-light mt-6"
        >
          Retry connection
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8" aria-busy={loading}>
      {/* Quality & Provenance Banner */}
      {data && (
        <div
          role="note"
          className="border border-white/20 bg-white/[0.04] p-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
                  data.data_kind === 'observed'
                    ? 'border-white bg-white text-black'
                    : 'border-white/40 text-white'
                }`}
              >
                {data.data_kind}
              </span>
              <span className="font-mono text-[11px] text-neutral-300">
                Engine {data.engine_version} · Run {data.run_id}
              </span>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
              An event listing is not evidence of a crowd
            </span>
          </div>
          {data.synthetic_note && (
            <p className="mt-2.5 leading-relaxed text-neutral-300">
              {data.synthetic_note}
            </p>
          )}
        </div>
      )}

      {/* 7 Analytical View Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-4">
        <div
          role="tablist"
          aria-label="Entertainment intelligence views"
          className="flex flex-wrap border border-white/20"
        >
          {VIEWS.map((view) => {
            const active = activeView === view.id;
            return (
              <button
                key={view.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveView(view.id)}
                className={`border-r border-white/20 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors last:border-r-0 ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-black text-neutral-400 hover:text-white'
                }`}
              >
                {view.label}
              </button>
            );
          })}
        </div>
        {loading && (
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-400">
            Syncing backend…
          </span>
        )}
      </div>

      {/* Synchronized Region & Date Filter Bar */}
      <div className="grid gap-4 border border-white/15 bg-black p-4 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
        <label className="block lg:col-span-4">
          <span className="eyebrow mb-1.5 block text-neutral-500">
            Region (click map or select parish)
          </span>
          <select
            value={selectedParish ?? ''}
            onChange={(e) => setSelectedParish(e.target.value || null)}
            className="select-minimal w-full py-2 text-xs"
          >
            <option value="">All Jamaica (14 parishes)</option>
            {(data?.available_parishes ?? []).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>

        <label className="block lg:col-span-3">
          <span className="eyebrow mb-1.5 block text-neutral-500">
            Date from
          </span>
          <input
            type="date"
            value={dateFrom || data?.date_filter.from || ''}
            min={data?.date_filter.min_date}
            max={data?.date_filter.max_date}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-white"
          />
        </label>

        <label className="block lg:col-span-3">
          <span className="eyebrow mb-1.5 block text-neutral-500">Date to</span>
          <input
            type="date"
            value={dateTo || data?.date_filter.to || ''}
            min={data?.date_filter.min_date}
            max={data?.date_filter.max_date}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-white"
          />
        </label>

        <div className="flex gap-2 lg:col-span-2">
          <button
            type="button"
            onClick={handleResetFilters}
            className="w-full border border-white/25 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-300 transition-colors hover:border-white hover:text-white"
          >
            Reset
          </button>
        </div>
      </div>

      <FilterChipsBar
        chips={activeChips}
        onResetAll={handleResetFilters}
        summary={
          data
            ? `${nf.format(data.summary.venues)} approved venues · ${nf.format(data.summary.event_listings)} listings`
            : undefined
        }
      />

      {error && data && (
        <div
          role="alert"
          className="border border-white/30 bg-white/5 px-4 py-3 font-mono text-xs text-white"
        >
          {error}
        </div>
      )}

      {/* KPI Summary Strip */}
      {data && (
        <dl className="grid grid-cols-2 gap-px border border-white/15 bg-white/15 sm:grid-cols-3 lg:grid-cols-6">
          <Kpi
            label="Venues"
            value={nf.format(data.summary.venues)}
            sub={selectedParish ?? 'National'}
          />
          <Kpi
            label="Event listings"
            value={
              data.summary.event_listings > 0
                ? nf.format(data.summary.event_listings)
                : 'Unavailable'
            }
            sub={
              data.summary.event_listings > 0
                ? 'Listings only (not crowds)'
                : '0 venue-linked listings'
            }
          />
          <Kpi
            label="H3 cells / DBSCAN"
            value={`${data.summary.h3_cells} / ${data.summary.dbscan_clusters}`}
            sub="Venue density · Res 8"
          />
          <Kpi
            label="Mean distance"
            value={`${data.summary.population_weighted_mean_distance_km} km`}
            sub={`${data.summary.share_within_10km_pct}% within 10 km`}
          />
          <Kpi
            label="Median price"
            value={
              data.summary.median_price_jmd !== null
                ? `JMD ${nf.format(data.summary.median_price_jmd)}`
                : 'Unavailable'
            }
            sub="Listed min"
          />
          <Kpi
            label="Peak day H3"
            value={String(data.summary.peak_day_h3_listings)}
            sub="Listings / day / cell"
          />
        </dl>
      )}

      {/* Synchronized Workspace Sub-Tabs (Map / Charts / Tables & Exports) */}
      {data ? (
        <div className="space-y-6">
          <SubTabs
            label="Intelligence workspace sections"
            value={workspaceTab}
            onChange={setWorkspaceTab}
            options={[
              { id: 'map', label: 'Map & Spatial View' },
              { id: 'charts', label: 'Analytical Charts' },
              {
                id: 'tables',
                label: 'Tables, Definitions & Exports',
                count: data.tables.parishes.length,
              },
            ]}
          />

          {workspaceTab === 'map' && (
            <IntelligenceMap
              data={data}
              activeView={activeView}
              selectedParish={selectedParish}
              onSelectParish={setSelectedParish}
            />
          )}

          {workspaceTab === 'charts' && (
            <IntelligenceCharts data={data} activeView={activeView} />
          )}

          {workspaceTab === 'tables' && (
            <div className="space-y-5">
              {/* Synchronized Parish / Venue Tables */}
              <CollapsiblePanel
                title="Parish & venue tables"
                subtitle="Click any parish row to synchronize map and charts"
                badge={`${data.tables.parishes.length} parishes · ${data.tables.venues.length} venues`}
                defaultOpen={true}
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="inline-flex border border-white/20">
                      <button
                        type="button"
                        aria-pressed={tableTab === 'parishes'}
                        onClick={() => setTableTab('parishes')}
                        className={`px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] ${
                          tableTab === 'parishes'
                            ? 'bg-white text-black'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Parishes ({data.tables.parishes.length})
                      </button>
                      <button
                        type="button"
                        aria-pressed={tableTab === 'venues'}
                        onClick={() => setTableTab('venues')}
                        className={`border-l border-white/20 px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] ${
                          tableTab === 'venues'
                            ? 'bg-white text-black'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Venues ({data.tables.venues.length})
                      </button>
                    </div>
                    <p className="font-mono text-[11px] text-neutral-500">
                      {tableTab === 'parishes'
                        ? 'Click any parish row to synchronize map & charts'
                        : `Showing venues for ${selectedParish ?? 'All Jamaica'}`}
                    </p>
                  </div>

                  {tableTab === 'parishes' ? (
                    <div className="overflow-x-auto border border-white/15">
                      <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                        <thead className="border-b border-white/20 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
                          <tr>
                            <th className="px-3.5 py-3">Parish</th>
                            <th className="px-3.5 py-3 text-right">Venues</th>
                            <th className="px-3.5 py-3 text-right">Listings</th>
                            <th className="px-3.5 py-3 text-right">
                              / 100 km²
                            </th>
                            <th className="px-3.5 py-3 text-right">
                              / 10k pop
                            </th>
                            <th className="px-3.5 py-3 text-right">
                              Mean dist
                            </th>
                            <th className="px-3.5 py-3 text-right">≤ 10 km</th>
                            <th className="px-3.5 py-3 text-right">
                              Median min
                            </th>
                            <th className="px-3.5 py-3 text-right">Kind</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/8">
                          {data.tables.parishes.map((row) => {
                            const active = selectedParish === row.name;
                            return (
                              <tr
                                key={row.name}
                                onClick={() =>
                                  setSelectedParish(active ? null : row.name)
                                }
                                className={`cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-white/15 text-white'
                                    : 'text-neutral-300 hover:bg-white/5'
                                }`}
                              >
                                <td className="px-3.5 py-2.5 font-medium text-white">
                                  {row.name}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono">
                                  {row.venues}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono">
                                  {row.event_listings}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono">
                                  {row.venues_per_100km2}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono">
                                  {row.venues_per_10k_people}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono text-sky-300">
                                  {row.mean_distance_km !== null
                                    ? `${row.mean_distance_km} km`
                                    : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono">
                                  {row.share_within_10km !== null
                                    ? `${row.share_within_10km}%`
                                    : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono">
                                  {row.median_price_min !== null
                                    ? `${row.price_currency ?? ''} ${nf.format(row.median_price_min)}`
                                    : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono text-[10px] uppercase text-neutral-500">
                                  {row.data_kind}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="max-h-[380px] overflow-auto border border-white/15">
                      <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                        <thead className="sticky top-0 bg-black font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
                          <tr className="border-b border-white/20">
                            <th className="px-3.5 py-3">Venue</th>
                            <th className="px-3.5 py-3">Parish</th>
                            <th className="px-3.5 py-3">Category</th>
                            <th className="px-3.5 py-3 text-right">Listings</th>
                            <th className="px-3.5 py-3 text-right">
                              Day share
                            </th>
                            <th className="px-3.5 py-3 text-right">
                              Road dist
                            </th>
                            <th className="px-3.5 py-3 text-right">
                              Pop ≤10 km
                            </th>
                            <th className="px-3.5 py-3">Top genres</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/8 text-neutral-300">
                          {data.tables.venues.map((v) => (
                            <tr
                              key={v.venue_id}
                              className="hover:bg-white/[0.03]"
                            >
                              <td className="px-3.5 py-2.5 font-medium text-white">
                                {v.name}
                              </td>
                              <td className="px-3.5 py-2.5">{v.parish}</td>
                              <td className="px-3.5 py-2.5 text-neutral-400">
                                {v.category}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono">
                                {v.event_listings}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono">
                                {v.listing_day_share}%
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono text-sky-300">
                                {v.nearest_road_m} m
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono">
                                {nf.format(v.population_within_10km)}
                              </td>
                              <td className="px-3.5 py-2.5 text-neutral-400">
                                {v.top_genres}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </CollapsiblePanel>

              {/* Metric Definitions, Sources, Caveats & Permitted Downloads */}
              <div className="space-y-4">
                <CollapsiblePanel
                  title="Metric definitions & analytical caveats"
                  subtitle="EPSG:3448 units, methodology notes, and pipeline limitations"
                  badge={`${data.metric_definitions.length} metrics`}
                  defaultOpen={false}
                >
                  <div className="space-y-4">
                    <dl className="divide-y divide-white/10">
                      {data.metric_definitions.map((m) => (
                        <div key={m.id} className="py-3 first:pt-0">
                          <dt className="flex flex-wrap items-baseline justify-between gap-2 text-xs font-medium text-white">
                            <span>
                              {m.view} — {m.name}
                            </span>
                            <span className="font-mono text-[10px] text-neutral-500">
                              {m.units}
                            </span>
                          </dt>
                          <dd className="mt-1 text-xs leading-relaxed text-neutral-400">
                            {m.definition}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <div className="border-t border-white/12 pt-4">
                      <p className="eyebrow text-neutral-500">
                        Pipeline caveats
                      </p>
                      <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-neutral-400">
                        {data.caveats.map((c) => (
                          <li key={c}>• {c}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </CollapsiblePanel>

                <div className="grid gap-4 lg:grid-cols-2">
                  <CollapsiblePanel
                    title="Source information & provenance"
                    subtitle="Observed and estimated layer attribution"
                    badge={`${data.sources.length} layers`}
                    defaultOpen={false}
                  >
                    <ul className="divide-y divide-white/10 text-xs">
                      {data.sources.map((s) => (
                        <li key={s.layer} className="py-3 first:pt-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-white">
                              {s.layer}
                            </span>
                            <span className="border border-white/20 px-1.5 py-0.5 font-mono text-[9px] uppercase text-neutral-300">
                              {s.data_kind}
                            </span>
                          </div>
                          <p className="mt-1 text-neutral-400">{s.source}</p>
                          <p className="mt-0.5 font-mono text-[10px] text-neutral-500">
                            License: {s.license}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </CollapsiblePanel>

                  <CollapsiblePanel
                    title="Permitted downloads"
                    subtitle="Pre-computed GeoJSON, CSV, and analysis outputs"
                    badge={`${data.downloads.length} files`}
                    defaultOpen={false}
                  >
                    <ul className="max-h-[300px] divide-y divide-white/8 overflow-y-auto text-xs">
                      {data.downloads.map((artifact) => (
                        <li
                          key={artifact.filename}
                          className="flex items-center justify-between gap-3 py-2.5 first:pt-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-mono text-[11px] text-white">
                              {artifact.filename}
                            </p>
                            <p className="truncate text-[11px] text-neutral-500">
                              {artifact.description}
                            </p>
                          </div>
                          <a
                            href={client.downloadUrl(artifact.url)}
                            download
                            className="shrink-0 border border-white/25 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-200 transition-colors hover:border-white hover:bg-white hover:text-black"
                          >
                            Download
                          </a>
                        </li>
                      ))}
                    </ul>
                  </CollapsiblePanel>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div
          role="status"
          className="h-[420px] border border-white/12 bg-neutral-950 motion-safe:animate-pulse"
        />
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="bg-black p-4">
      <dt className="eyebrow text-neutral-500">{label}</dt>
      <dd className="mt-2 font-mono text-lg font-medium tabular-nums text-white">
        {value}
      </dd>
      <p className="mt-1 font-mono text-[10px] text-neutral-500">{sub}</p>
    </div>
  );
}
