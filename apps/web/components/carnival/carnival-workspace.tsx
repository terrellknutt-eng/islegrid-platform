'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import type { EChartsCoreOption } from 'echarts';
import {
  createFestivalClient,
  type FestivalIntelligenceResponse,
  type FestivalSummary,
} from '@islegrid/sdk';
import { API_BASE_URL } from '@/lib/api-config';
import { CollapsiblePanel } from '@/components/collapsible-panel';
import { FilterChipsBar, type FilterChip } from '@/components/ui/filter-chips';
import { SubTabs } from '@/components/ui/sub-tabs';
import type { CarnivalLayerToggles } from './carnival-map';

const CarnivalMap = dynamic(
  () => import('./carnival-map').then((m) => m.CarnivalMap),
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

const EChartCanvas = dynamic(
  () =>
    import('@/components/workbench/echarts-panel').then((m) => m.EChartCanvas),
  { ssr: false },
);

const nf = new Intl.NumberFormat('en-US');
const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';

export function CarnivalWorkspace() {
  const client = useMemo(() => createFestivalClient(API_BASE_URL), []);

  const [festivals, setFestivals] = useState<FestivalSummary[]>([]);
  const [festivalId, setFestivalId] = useState('jamaica-carnival-2026');
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedSeason, setSelectedSeason] = useState('all');
  const [bufferMeters, setBufferMeters] = useState(250);
  const [catchmentMeters, setCatchmentMeters] = useState(1000);
  const [layers, setLayers] = useState<CarnivalLayerToggles>({
    closures: true,
    routes: true,
    buffers: true,
    catchments: true,
    events: true,
    parking: true,
    commercial: false,
  });

  const [data, setData] = useState<FestivalIntelligenceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [workspaceTab, setWorkspaceTab] = useState<
    'map' | 'analytics' | 'provenance'
  >('map');
  const [projection2027, setProjection2027] = useState<{
    confirmed_road_march?: string;
    projected_event_count?: number;
    peak_day?: string;
    peak_day_events?: number;
    method?: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(
      `${API_BASE_URL.replace(/\/+$/, '')}/intelligence/festivals/jamaica-carnival-2027/projection`,
      { signal: controller.signal },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((body: Record<string, unknown> | null) => {
        if (!body) return;
        const summary = (body.summary ?? body) as Record<string, unknown>;
        setProjection2027({
          confirmed_road_march: String(
            summary.confirmed_road_march ?? '2027-04-04',
          ),
          projected_event_count: Number(
            summary.projected_events ??
              summary.projected_event_count ??
              (Array.isArray(body.events) ? body.events.length : 49),
          ),
          peak_day: String(summary.peak_day ?? '2027-04-03'),
          peak_day_events: Number(summary.peak_day_events ?? 9),
          method:
            typeof summary.method === 'string'
              ? summary.method
              : '2026 events shifted by 357 days to preserve weekdays; 2026 listed prices carried forward.',
        });
      })
      .catch(() => {
        // Projection endpoint optional; hide cleanly if unavailable.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    client
      .listFestivals(controller.signal)
      .then((list) => {
        setFestivals(list);
        if (list.length > 0 && !list.some((f) => f.id === festivalId)) {
          setFestivalId(list[0]!.id);
        }
      })
      .catch(() => {
        // Primary fetch below surfaces connection errors.
      });
    return () => controller.abort();
  }, [client, festivalId]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await client.getFestival(festivalId, {
          year: selectedYear,
          season: selectedSeason,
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
            : 'Unable to load festival intelligence API.',
        );
        setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, festivalId, selectedYear, selectedSeason, reloadSeq]);

  const activeChips = useMemo<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    if (selectedYear !== null) {
      chips.push({
        id: 'year',
        label: 'Year',
        value: String(selectedYear),
        onRemove: () => setSelectedYear(null),
      });
    }
    if (selectedSeason !== 'all') {
      chips.push({
        id: 'season',
        label: 'Season',
        value: selectedSeason,
        onRemove: () => setSelectedSeason('all'),
      });
    }
    if (bufferMeters !== 250) {
      chips.push({
        id: 'buffer',
        label: 'Corridor buffer',
        value: `${bufferMeters} m`,
        onRemove: () => setBufferMeters(250),
      });
    }
    if (catchmentMeters !== 1000) {
      chips.push({
        id: 'catchment',
        label: 'Catchment',
        value: `${catchmentMeters} m`,
        onRemove: () => setCatchmentMeters(1000),
      });
    }
    return chips;
  }, [selectedYear, selectedSeason, bufferMeters, catchmentMeters]);

  const bufferChartOption = useMemo<EChartsCoreOption>(() => {
    const rows = data?.corridor_buffer_summary ?? [];
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#000000',
        borderColor: 'rgba(255,255,255,0.22)',
        borderWidth: 1,
        textStyle: { color: '#ffffff', fontFamily: MONO_FONT, fontSize: 11 },
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10, fontFamily: MONO_FONT },
      },
      grid: { top: 30, right: 16, bottom: 28, left: 42 },
      xAxis: {
        type: 'category',
        data: rows.map((r) => `${r.buffer_m} m`),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#d4d4d4', fontSize: 11, fontFamily: MONO_FONT },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      series: [
        {
          name: 'Commercial',
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color: '#ffffff' },
          data: rows.map((r) => r.commercial_total),
        },
        {
          name: 'Parking',
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color: '#38bdf8' },
          data: rows.map((r) => r.parking_total),
        },
        {
          name: 'Transport',
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color: '#737373' },
          data: rows.map((r) => r.transport_total),
        },
        {
          name: 'Accommodation',
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color: '#f59e0b' },
          data: rows.map((r) => r.accommodation_total),
        },
      ],
    };
  }, [data?.corridor_buffer_summary]);

  const activeBufferSummary = useMemo(
    () =>
      data?.corridor_buffer_summary.find((b) => b.buffer_m === bufferMeters) ??
      data?.corridor_buffer_summary[0] ??
      null,
    [data?.corridor_buffer_summary, bufferMeters],
  );

  const activeSponsorCatchments = useMemo(
    () =>
      (data?.sponsor_catchments ?? []).filter(
        (s) => s.radius_m === catchmentMeters,
      ),
    [data?.sponsor_catchments, catchmentMeters],
  );

  const toggleLayer = (key: keyof CarnivalLayerToggles) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (error && !data) {
    return (
      <div role="alert" className="border border-white/25 bg-black p-6 sm:p-8">
        <p className="eyebrow text-neutral-400">Festival API unavailable</p>
        <p className="mt-3 text-lg font-medium text-white">
          Unable to load verified festival intelligence outputs.
        </p>
        <p className="mt-2 font-mono text-xs text-neutral-400">{error}</p>
        <p className="mt-3 text-xs text-neutral-500">
          Ensure FastAPI is running at <code>{API_BASE_URL}</code> and festival
          outputs exist under{' '}
          <code>data/processed/estimated/jm/festivals/</code>.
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
      {/* Provenance & Historical Closure Validity Banner */}
      {data && (
        <div
          role="note"
          className="border border-white/20 bg-white/[0.04] p-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="border border-white bg-white px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-black">
                Observed sources
              </span>
              <span className="border border-amber-400/60 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-amber-200">
                Historical · 12 Apr 2026 closures expired
              </span>
              <span className="border border-sky-400/70 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-sky-300">
                Estimated catchments ({data.data_kind})
              </span>
            </div>
            <span className="font-mono text-[10px] text-neutral-400">
              Run {data.run_id} · {data.festival.projected_crs}
            </span>
          </div>
          <p className="mt-2.5 leading-relaxed text-neutral-300">
            Carnival 2026 records are historical (28 Mar – 26 Jul 2026); JCF
            road closures were valid on <strong>12 Apr 2026 only</strong> and
            are not currently active. Foot-traffic measurements are{' '}
            <code className="text-white">unavailable</code> (no real counts
            imported). No attendance, live crowds, or spending are estimated.
          </p>
        </div>
      )}

      {/* Carnival 2027 Outlook (Projected, not announced) */}
      {projection2027 && (
        <CollapsiblePanel
          title="Carnival 2027 outlook (Projected, not announced)"
          subtitle={`Confirmed Road March: ${projection2027.confirmed_road_march} · ${projection2027.projected_event_count} projected events`}
          badge="estimated projection"
          defaultOpen={false}
        >
          <div className="grid gap-4 text-xs sm:grid-cols-3">
            <div>
              <p className="font-mono text-[10px] uppercase text-neutral-500">
                Confirmed (Visit Jamaica)
              </p>
              <p className="mt-1 font-mono text-white">
                Road March · {projection2027.confirmed_road_march}
              </p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase text-neutral-500">
                Projected events (Estimated)
              </p>
              <p className="mt-1 font-mono text-sky-300">
                {projection2027.projected_event_count} events · Peak{' '}
                {projection2027.peak_day} ({projection2027.peak_day_events})
              </p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase text-neutral-500">
                Method &amp; Caveat
              </p>
              <p className="mt-1 leading-relaxed text-neutral-400">
                {projection2027.method} Never projects attendance, crowds, or
                spending.
              </p>
            </div>
          </div>
        </CollapsiblePanel>
      )}

      {/* Season, Year, Buffer & Catchment Filter Bar */}
      <div className="grid gap-4 border border-white/15 bg-black p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block">
          <span className="eyebrow mb-1.5 block text-neutral-500">
            Festival
          </span>
          <select
            value={festivalId}
            onChange={(e) => setFestivalId(e.target.value)}
            className="select-minimal w-full py-2 text-xs"
          >
            {festivals.length > 0 ? (
              festivals.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))
            ) : (
              <option value="jamaica-carnival-2026">
                Jamaica Carnival 2026
              </option>
            )}
          </select>
        </label>

        <label className="block">
          <span className="eyebrow mb-1.5 block text-neutral-500">Year</span>
          <select
            value={selectedYear ?? ''}
            onChange={(e) =>
              setSelectedYear(e.target.value ? Number(e.target.value) : null)
            }
            className="select-minimal w-full py-2 text-xs"
          >
            <option value="">All available years</option>
            {(data?.available_years ?? [2026]).map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="eyebrow mb-1.5 block text-neutral-500">Season</span>
          <select
            value={selectedSeason}
            onChange={(e) => setSelectedSeason(e.target.value)}
            className="select-minimal w-full py-2 text-xs"
          >
            {(
              data?.available_seasons ?? [
                { id: 'all', label: 'All season' },
                { id: 'carnival_week', label: 'Carnival Week (Apr)' },
                { id: 'post_season', label: 'Post-Season (May–Dec)' },
              ]
            ).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="eyebrow mb-1.5 block text-neutral-500">
            Corridor buffer
          </span>
          <select
            value={bufferMeters}
            onChange={(e) => setBufferMeters(Number(e.target.value))}
            className="select-minimal w-full py-2 text-xs"
          >
            <option value={100}>100 m</option>
            <option value={250}>250 m</option>
            <option value={500}>500 m</option>
          </select>
        </label>

        <label className="block">
          <span className="eyebrow mb-1.5 block text-neutral-500">
            Catchment radius
          </span>
          <select
            value={catchmentMeters}
            onChange={(e) => setCatchmentMeters(Number(e.target.value))}
            className="select-minimal w-full py-2 text-xs"
          >
            <option value={500}>500 m</option>
            <option value={1000}>1,000 m</option>
          </select>
        </label>
      </div>

      <FilterChipsBar
        chips={activeChips}
        onResetAll={() => {
          setSelectedYear(null);
          setSelectedSeason('all');
          setBufferMeters(250);
          setCatchmentMeters(1000);
        }}
        summary={
          data
            ? `${data.events.length} sourced events · ${data.counts.closures ?? 0} official closures`
            : undefined
        }
      />

      {/* KPI Strip */}
      {data && (
        <dl className="grid grid-cols-2 gap-px border border-white/15 bg-white/15 sm:grid-cols-3 lg:grid-cols-6">
          <Kpi
            label="Sourced events"
            value={`${data.events.length} (${data.events.filter((e) => e.mapped).length} mapped)`}
            tag="observed"
          />
          <Kpi
            label="Official closures"
            value={String(data.counts.closures ?? 0)}
            tag="observed"
          />
          <Kpi
            label="Verified routes"
            value={
              (data.counts.verified_routes ?? 0) > 0
                ? String(data.counts.verified_routes)
                : 'Not available'
            }
            tag="status"
          />
          <Kpi
            label={`Commercial (${bufferMeters} m)`}
            value={
              activeBufferSummary
                ? nf.format(activeBufferSummary.commercial_total)
                : '—'
            }
            tag="estimated"
          />
          <Kpi
            label={`Parking (${bufferMeters} m)`}
            value={
              activeBufferSummary
                ? nf.format(activeBufferSummary.parking_total)
                : '—'
            }
            tag="observed"
          />
          <Kpi
            label={`Est. residents (${bufferMeters} m)`}
            value={
              activeBufferSummary
                ? nf.format(Math.round(activeBufferSummary.population_estimate))
                : '—'
            }
            tag="estimated"
          />
        </dl>
      )}

      {/* Workspace Sub-Tabs */}
      {data && (
        <SubTabs
          label="Carnival workspace sections"
          value={workspaceTab}
          onChange={setWorkspaceTab}
          options={[
            { id: 'map', label: 'Map & Corridor Layers' },
            {
              id: 'analytics',
              label: 'Catchments, Parking & Overlap',
              count: data.events.length,
            },
            {
              id: 'provenance',
              label: 'Provenance & Exports',
              count: data.downloads.length,
            },
          ]}
        />
      )}

      {/* Map + Layer Toggles */}
      {data && workspaceTab === 'map' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-9">
            <CarnivalMap
              data={data}
              layers={layers}
              bufferMeters={bufferMeters}
              catchmentMeters={catchmentMeters}
            />
          </div>

          <aside
            aria-label="Festival map layers"
            className="space-y-4 border border-white/15 bg-black p-5 lg:col-span-3"
          >
            <p className="eyebrow border-b border-white/12 pb-2.5 text-neutral-400">
              Map layers
            </p>
            <div className="space-y-3 text-xs">
              {(
                [
                  [
                    'closures',
                    'Historical road closures (12 Apr 2026)',
                    'observed · expired',
                  ],
                  ['routes', 'Verified parade routes', 'not_available'],
                  ['events', 'Mapped festival events', 'observed'],
                  [
                    'buffers',
                    `Corridor buffer (${bufferMeters} m)`,
                    'estimated',
                  ],
                  [
                    'catchments',
                    `Venue catchments (${catchmentMeters} m)`,
                    'estimated',
                  ],
                  ['parking', 'OSM parking facilities', 'observed'],
                  ['commercial', 'OSM commercial POIs', 'observed'],
                ] as const
              ).map(([key, label, kind]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center justify-between gap-2 text-neutral-300 hover:text-white"
                >
                  <div>
                    <span className="block">{label}</span>
                    <span className="font-mono text-[9px] uppercase text-neutral-500">
                      {kind}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={layers[key]}
                    onChange={() => toggleLayer(key)}
                    className="h-4 w-4 accent-white"
                  />
                </label>
              ))}
            </div>
            <p className="border-t border-white/12 pt-3 text-[11px] leading-relaxed text-neutral-500">
              Route status:{' '}
              <span className="font-mono text-neutral-300">
                {data.status.routes ?? 'unknown'}
              </span>
            </p>
          </aside>
        </div>
      )}

      {/* Commercial Catchments & Sponsorship Opportunity Indicators */}
      {data && workspaceTab === 'analytics' && (
        <CollapsiblePanel
          title="Commercial catchments & sponsorship indicators"
          subtitle={`Corridor buffers (${bufferMeters} m) and venue catchments (${catchmentMeters} m)`}
          badge="estimated"
          defaultOpen={true}
        >
          <div className="grid gap-6 xl:grid-cols-12">
            <section className="border border-white/15 bg-black p-5 xl:col-span-7">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow text-neutral-300">
                    Commercial catchments along closure corridors
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    OSM features within 100 m, 250 m and 500 m buffers
                    (EPSG:3448)
                  </p>
                </div>
                <span className="border border-sky-400/60 px-1.5 py-0.5 font-mono text-[9px] uppercase text-sky-300">
                  estimated
                </span>
              </div>
              <EChartCanvas
                option={bufferChartOption}
                label="Corridor buffer infrastructure breakdown chart"
                height={250}
              />
              <div className="mt-4 overflow-x-auto border-t border-white/12 pt-3">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="text-[10px] uppercase text-neutral-500">
                    <tr>
                      <th className="py-1.5 pr-3">Buffer</th>
                      <th className="py-1.5 pr-3 text-right">Area (km²)</th>
                      <th className="py-1.5 pr-3 text-right">Commercial</th>
                      <th className="py-1.5 pr-3 text-right">Parking</th>
                      <th className="py-1.5 pr-3 text-right">Transport</th>
                      <th className="py-1.5 text-right">WorldPop Est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8 text-neutral-300">
                    {data.corridor_buffer_summary.map((row) => (
                      <tr
                        key={row.buffer_m}
                        className={
                          row.buffer_m === bufferMeters
                            ? 'bg-white/10 text-white'
                            : ''
                        }
                      >
                        <td className="py-1.5 pr-3">{row.buffer_m} m</td>
                        <td className="py-1.5 pr-3 text-right">
                          {row.area_km2.toFixed(2)}
                        </td>
                        <td className="py-1.5 pr-3 text-right">
                          {row.commercial_total}
                        </td>
                        <td className="py-1.5 pr-3 text-right text-sky-300">
                          {row.parking_total}
                        </td>
                        <td className="py-1.5 pr-3 text-right">
                          {row.transport_total}
                        </td>
                        <td className="py-1.5 text-right">
                          {nf.format(Math.round(row.population_estimate))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="border border-white/15 bg-black p-5 xl:col-span-5">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow text-neutral-300">
                    Sponsorship opportunity indicators ({catchmentMeters} m)
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    Potential commercial &amp; resident reach near mapped venues
                    — not visitors or sales
                  </p>
                </div>
                <span className="border border-sky-400/60 px-1.5 py-0.5 font-mono text-[9px] uppercase text-sky-300">
                  estimated
                </span>
              </div>

              <div className="space-y-4">
                {activeSponsorCatchments.map((item) => (
                  <div
                    key={`${item.venue_name}-${item.radius_m}`}
                    className="border border-white/12 p-4"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-medium text-white">
                        {item.venue_name}
                      </h3>
                      <span className="font-mono text-[10px] text-neutral-500">
                        {item.radius_m} m radius
                      </span>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-3 border-y border-white/10 py-3 font-mono text-xs">
                      <div>
                        <dt className="text-[10px] uppercase text-neutral-500">
                          Commercial POIs
                        </dt>
                        <dd className="mt-0.5 text-base text-white">
                          {item.commercial_establishments}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] uppercase text-neutral-500">
                          WorldPop Residents
                        </dt>
                        <dd className="mt-0.5 text-base text-amber-400">
                          {nf.format(item.population_estimate)}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-2.5 font-mono text-[10px] leading-relaxed text-neutral-400">
                      Restaurants: {item.restaurants} · Bars: {item.bars} ·
                      Fuel: {item.fuel} · Supermarkets: {item.supermarkets} ·
                      Convenience: {item.convenience} · Alcohol:{' '}
                      {item.alcohol_shops}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </CollapsiblePanel>
      )}

      {/* Accessibility & Parking (Straight-line vs Road-Network separately) */}
      {data && (
        <CollapsiblePanel
          title="Venue accessibility & parking (straight-line vs. road network)"
          subtitle="Euclidean and OSM road-graph distances in EPSG:3448 metres"
          badge={`${data.venue_accessibility.length} venues`}
          defaultOpen={false}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead className="border-b border-white/20 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                <tr>
                  <th className="py-2.5 pr-4">Venue</th>
                  <th className="py-2.5 pr-4 text-right">
                    Parking (straight / road)
                  </th>
                  <th className="py-2.5 pr-4 text-right">Parking ≤ 2 km</th>
                  <th className="py-2.5 pr-4 text-right">
                    Transport (straight / road)
                  </th>
                  <th className="py-2.5 pr-4 text-right">
                    Lodging (straight / road)
                  </th>
                  <th className="py-2.5 text-right">Nearest closure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 font-mono text-[11px]">
                {data.venue_accessibility.map((row) => (
                  <tr key={row.venue_name}>
                    <td className="py-3 pr-4 font-sans text-xs">
                      <p className="font-medium text-white">{row.venue_name}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-neutral-500">
                        {row.location_source}
                      </p>
                    </td>
                    <td className="py-3 pr-4 text-right text-sky-300">
                      {row.nearest_parking_euclidean_m ?? '—'} m /{' '}
                      {row.nearest_parking_network_m ?? '—'} m
                    </td>
                    <td className="py-3 pr-4 text-right text-white">
                      {row.parking_within_2000m_euclidean}
                    </td>
                    <td className="py-3 pr-4 text-right text-neutral-300">
                      {row.nearest_transport_euclidean_m ?? '—'} m /{' '}
                      {row.nearest_transport_network_m ?? '—'} m
                    </td>
                    <td className="py-3 pr-4 text-right text-neutral-300">
                      {row.nearest_accommodation_euclidean_m ?? '—'} m /{' '}
                      {row.nearest_accommodation_network_m ?? '—'} m
                    </td>
                    <td className="py-3 text-right text-neutral-400">
                      {row.nearest_corridor_euclidean_m ?? '—'} m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CollapsiblePanel>
      )}

      {/* Sourced Events, Pricing & Scheduling Overlap */}
      {data && (
        <CollapsiblePanel
          title="Sourced events, ticket pricing & scheduling overlap"
          subtitle="Verified event dates, published prices, and same-day overlaps"
          badge={`${data.events.length} events`}
          defaultOpen={false}
        >
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="border border-white/15 bg-black p-5 lg:col-span-7">
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/12 pb-3">
                <p className="eyebrow text-neutral-300">
                  Sourced historical events ({data.events.length})
                </p>
                <span className="border border-white bg-white px-1.5 py-0.5 font-mono text-[9px] uppercase text-black">
                  observed
                </span>
              </div>
              <ul className="divide-y divide-white/10 text-xs">
                {data.events.map((ev) => (
                  <li key={ev.event_id} className="space-y-1.5 py-3.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium text-white">{ev.name}</span>
                      <span className="font-mono text-[10px] text-neutral-400">
                        {ev.local_date} · {ev.event_type} ·{' '}
                        {ev.mapped
                          ? 'Mapped'
                          : 'Unmapped (no published location)'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-neutral-400">
                      Venue: {ev.venue_name} · {ev.location_source}
                    </p>
                    <p className="text-neutral-400">{ev.notes}</p>
                    {ev.source_url && (
                      <p className="truncate font-mono text-[10px] text-neutral-500">
                        Source:{' '}
                        <a
                          href={ev.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-neutral-300 underline underline-offset-2 hover:text-white"
                        >
                          {ev.source_url}
                        </a>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <div className="space-y-6 lg:col-span-5">
              {/* Ticket Pricing */}
              <section className="border border-white/15 bg-black p-5">
                <div className="flex items-center justify-between gap-2 border-b border-white/12 pb-3">
                  <p className="eyebrow text-neutral-300">
                    Ticket price geography
                  </p>
                  <span className="font-mono text-[10px] uppercase text-neutral-400">
                    {data.ticket_prices.length > 0
                      ? 'observed'
                      : 'not available'}
                  </span>
                </div>
                {data.ticket_prices.length === 0 ? (
                  <div className="mt-4 space-y-2 text-xs text-neutral-400">
                    <p className="font-medium text-white">
                      No sourced organizer prices with currency published.
                    </p>
                    <p className="font-mono text-[11px] text-neutral-500">
                      Backend status: {data.status.ticket_price_geography}
                    </p>
                  </div>
                ) : (
                  <ul className="mt-3 divide-y divide-white/10 font-mono text-xs">
                    {data.ticket_prices.map((p) => (
                      <li
                        key={p.event_id}
                        className="flex justify-between gap-2 py-2"
                      >
                        <span className="font-sans text-white">{p.name}</span>
                        <span className="text-sky-300">
                          {p.currency} {p.price_min}–{p.price_max}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Scheduling Overlap */}
              <section className="border border-white/15 bg-black p-5">
                <div className="flex items-center justify-between gap-2 border-b border-white/12 pb-3">
                  <p className="eyebrow text-neutral-300">
                    Scheduling overlap &amp; daily concentration
                  </p>
                  <span className="font-mono text-[10px] uppercase text-neutral-400">
                    {data.scheduling_overlap.length} pairs
                  </span>
                </div>
                {data.scheduling_overlap.length === 0 ? (
                  <p className="mt-4 text-xs text-neutral-400">
                    No same-date overlapping event pairs detected in the active
                    season/year filter.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-white/10 font-mono text-[11px]">
                    {data.scheduling_overlap.map((ov) => (
                      <li
                        key={`${ov.event_a}-${ov.event_b}-${ov.local_date}`}
                        className="py-2 text-neutral-300"
                      >
                        {ov.local_date}: {ov.event_a} ↔ {ov.event_b} (
                        {ov.overlap})
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 border-t border-white/10 pt-3">
                  <p className="eyebrow text-neutral-500">Events per date</p>
                  <div className="mt-2 flex flex-wrap gap-2 font-mono text-[11px]">
                    {data.events_per_day.map((d) => (
                      <span
                        key={d.local_date}
                        className="border border-white/15 px-2 py-1 text-neutral-300"
                      >
                        {d.local_date}: {d.events}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </CollapsiblePanel>
      )}

      {/* Source, Date, Methodology, Provenance Matrix & Permitted Downloads */}
      {data && workspaceTab === 'provenance' && (
        <CollapsiblePanel
          title="Provenance, methodology & permitted downloads"
          subtitle="Observed and estimated layer lineage and downloadable files"
          badge={`${data.downloads.length} files`}
          defaultOpen={true}
        >
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-5 border border-white/15 bg-black p-6 lg:col-span-7">
              <p className="eyebrow border-b border-white/12 pb-3 text-neutral-400">
                Provenance (observed &amp; estimated) &amp; methodology
              </p>
              <ul className="divide-y divide-white/10 text-xs">
                {data.provenance_layers.map((item) => (
                  <li key={item.layer} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-white">
                        {item.layer}
                      </span>
                      <span
                        className={`border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] ${
                          item.data_kind === 'observed'
                            ? 'border-white bg-white text-black'
                            : item.data_kind === 'estimated'
                              ? 'border-sky-400/70 text-sky-300'
                              : 'border-dashed border-white/30 text-neutral-400'
                        }`}
                      >
                        {item.data_kind}
                      </span>
                    </div>
                    <p className="mt-1 text-neutral-300">{item.source}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-neutral-500">
                      Date: {item.date} · {item.notes}
                    </p>
                  </li>
                ))}
              </ul>

              <div className="border-t border-white/12 pt-4">
                <p className="eyebrow text-neutral-500">Methodology</p>
                <dl className="mt-3 space-y-3 text-xs">
                  {data.methodology.map((m) => (
                    <div key={m.topic}>
                      <dt className="font-medium text-white">{m.topic}</dt>
                      <dd className="mt-0.5 leading-relaxed text-neutral-400">
                        {m.detail}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>

            <section className="border border-white/15 bg-black p-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2 border-b border-white/12 pb-3">
                <p className="eyebrow text-neutral-400">Permitted downloads</p>
                <span className="font-mono text-[10px] uppercase text-neutral-400">
                  {data.downloads.length} files
                </span>
              </div>
              <ul className="mt-3 max-h-[380px] divide-y divide-white/8 overflow-y-auto text-xs">
                {data.downloads.map((dl) => (
                  <li
                    key={dl.filename}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[11px] text-white">
                        {dl.filename}
                      </p>
                      <p className="truncate text-[11px] text-neutral-500">
                        {dl.description}
                      </p>
                    </div>
                    <a
                      href={client.downloadUrl(dl.url)}
                      download
                      className="shrink-0 border border-white/25 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-200 transition-colors hover:border-white hover:bg-white hover:text-black"
                    >
                      Download
                    </a>
                  </li>
                ))}
              </ul>
              <div className="mt-5 border-t border-white/12 pt-4">
                <p className="eyebrow text-neutral-500">Key caveats</p>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-neutral-400">
                  {data.caveats.map((c) => (
                    <li key={c}>• {c}</li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </CollapsiblePanel>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  tag,
}: {
  label: string;
  value: string;
  tag: string;
}) {
  return (
    <div className="bg-black p-4">
      <dt className="eyebrow text-neutral-500">{label}</dt>
      <dd className="mt-2 font-mono text-base font-medium tabular-nums text-white">
        {value}
      </dd>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-neutral-500">
        {tag}
      </p>
    </div>
  );
}
