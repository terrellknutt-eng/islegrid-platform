'use client';

import { useCallback, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Bounds, SpatialPointFeature } from '@islegrid/maps';
import {
  EXPLORER_COUNTRY_IDS,
  type ExplorerCountryId,
} from '@/lib/explorer/types';
import { REGION_BBOX, getTerritory } from '@/lib/geo/caribbean';
import { padBBox } from '@/lib/geo/geometry';
import {
  WORKBENCH_DATASETS,
  buildCaribbeanBoundariesGeoJson,
  buildCategoryBreakdown,
  buildChoroplethGeoJson,
  buildTimeSeries,
  filterDatasetPoints,
  getWorkbenchDataset,
} from '@/lib/workbench/datasets';
import { CollapsiblePanel } from '@/components/collapsible-panel';
import { FilterChipsBar, type FilterChip } from '@/components/ui/filter-chips';
import { SideDrawer } from '@/components/ui/side-drawer';
import { AttributeTable } from './attribute-table';
import { DownloadPanel } from './download-panel';
import type { MapLayerToggles } from './geospatial-map';
import { ProvenanceCard } from './provenance-card';

const GeospatialMap = dynamic(
  () => import('./geospatial-map').then((m) => m.GeospatialMap),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="h-full w-full border border-white/12 bg-neutral-950 motion-safe:animate-pulse"
      />
    ),
  },
);

const CategoryBreakdownChart = dynamic(
  () => import('./echarts-panel').then((m) => m.CategoryBreakdownChart),
  { ssr: false },
);

const TimeSeriesChart = dynamic(
  () => import('./echarts-panel').then((m) => m.TimeSeriesChart),
  { ssr: false },
);

type WorkbenchMode = 'explore' | 'analyze' | 'download';

const MODES: readonly { id: WorkbenchMode; label: string }[] = [
  { id: 'explore', label: 'Explore' },
  { id: 'analyze', label: 'Analyze' },
  { id: 'download', label: 'Download' },
];

export function DataWorkbench() {
  const [mode, setMode] = useState<WorkbenchMode>('explore');
  const [countryId, setCountryId] = useState<ExplorerCountryId | 'ALL'>('ALL');
  const [datasetId, setDatasetId] = useState<string>(
    'caribbean-observed-boundaries',
  );
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [region, setRegion] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('2026-01-01');
  const [dateTo, setDateTo] = useState('2026-12-31');
  const [withinViewport, setWithinViewport] = useState(false);
  const [viewportBounds, setViewportBounds] = useState<Bounds | null>(null);
  const [layers, setLayers] = useState<MapLayerToggles>(
    () => getWorkbenchDataset('caribbean-observed-boundaries').defaultLayers,
  );
  const [selectedFeature, setSelectedFeature] =
    useState<SpatialPointFeature | null>(null);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [provenanceDrawerOpen, setProvenanceDrawerOpen] = useState(false);

  const dataset = useMemo(() => getWorkbenchDataset(datasetId), [datasetId]);

  const boundariesGeoJson = useMemo(
    () => buildCaribbeanBoundariesGeoJson(),
    [],
  );

  const availableCategories = useMemo(() => {
    const set = new Set(dataset.points.map((p) => p.category));
    return [...set].sort();
  }, [dataset]);

  const availableRegions = useMemo(() => {
    const set = new Set(dataset.points.map((p) => p.region));
    return [...set].sort();
  }, [dataset]);

  const filteredPoints = useMemo(
    () =>
      filterDatasetPoints(dataset, {
        countryId,
        datasetId,
        search,
        category,
        region,
        dateFrom,
        dateTo,
        withinViewport,
        viewportBounds,
      }),
    [
      dataset,
      countryId,
      datasetId,
      search,
      category,
      region,
      dateFrom,
      dateTo,
      withinViewport,
      viewportBounds,
    ],
  );

  const choroplethGeoJson = useMemo(
    () => buildChoroplethGeoJson(dataset, filteredPoints),
    [dataset, filteredPoints],
  );

  const timeSeries = useMemo(
    () => buildTimeSeries(filteredPoints),
    [filteredPoints],
  );

  const categoryBreakdown = useMemo(
    () => buildCategoryBreakdown(filteredPoints),
    [filteredPoints],
  );

  const fitBounds = useMemo<Bounds>(() => {
    if (countryId !== 'ALL') {
      const territory = getTerritory(countryId);
      if (territory) {
        const b = padBBox(territory.bbox, 0.14, 0.45);
        return [b[0], b[1], b[2], b[3]];
      }
    }
    const b = padBBox(REGION_BBOX, 0.04);
    return [b[0], b[1], b[2], b[3]];
  }, [countryId]);

  const handleDatasetChange = useCallback((nextId: string) => {
    const next = getWorkbenchDataset(nextId);
    setDatasetId(next.id);
    setLayers(next.defaultLayers);
    setCategory('ALL');
    setRegion('ALL');
    setDateFrom(next.dateRange[0]);
    setDateTo(next.dateRange[1]);
    setSelectedFeature(null);
    if (next.countryIds.length === 1 && next.countryIds[0]) {
      setCountryId(next.countryIds[0]);
    } else if (next.countryIds.length > 1) {
      setCountryId('ALL');
    }
  }, []);

  const handleCountryChange = useCallback(
    (nextCountry: ExplorerCountryId | 'ALL') => {
      setCountryId(nextCountry);
      setRegion('ALL');
      setSelectedFeature(null);
      if (nextCountry !== 'ALL' && !dataset.countryIds.includes(nextCountry)) {
        // Keep the user informed by switching to the regional observed boundaries dataset
        // when picking a coming-soon market that has no fixture points.
        const observed = getWorkbenchDataset('caribbean-observed-boundaries');
        setDatasetId(observed.id);
        setLayers(observed.defaultLayers);
        setCategory('ALL');
        setDateFrom(observed.dateRange[0]);
        setDateTo(observed.dateRange[1]);
      }
    },
    [dataset],
  );

  const handleResetFilters = () => {
    setCountryId('ALL');
    setSearch('');
    setCategory('ALL');
    setRegion('ALL');
    setDateFrom(dataset.dateRange[0]);
    setDateTo(dataset.dateRange[1]);
    setWithinViewport(false);
    setSelectedFeature(null);
  };

  const toggleLayer = (key: keyof MapLayerToggles) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeFilterChips = useMemo<FilterChip[]>(() => {
    const list: FilterChip[] = [];
    if (countryId !== 'ALL') {
      list.push({
        id: 'country',
        label: 'Country',
        value: getTerritory(countryId)?.name ?? countryId,
        onRemove: () => handleCountryChange('ALL'),
      });
    }
    if (category !== 'ALL') {
      list.push({
        id: 'category',
        label: 'Category',
        value: category,
        onRemove: () => setCategory('ALL'),
      });
    }
    if (region !== 'ALL') {
      list.push({
        id: 'region',
        label: 'Region',
        value: region,
        onRemove: () => setRegion('ALL'),
      });
    }
    if (search.trim()) {
      list.push({
        id: 'search',
        label: 'Search',
        value: search.trim(),
        onRemove: () => setSearch(''),
      });
    }
    if (withinViewport) {
      list.push({
        id: 'viewport',
        label: 'Bounds',
        value: 'Within viewport',
        onRemove: () => setWithinViewport(false),
      });
    }
    return list;
  }, [
    countryId,
    category,
    region,
    search,
    withinViewport,
    handleCountryChange,
  ]);

  const meanMetric = useMemo(() => {
    if (filteredPoints.length === 0) return null;
    const sum = filteredPoints.reduce((acc, p) => acc + p.value, 0);
    return Number((sum / filteredPoints.length).toFixed(1));
  }, [filteredPoints]);

  return (
    <div className="space-y-6">
      {/* Top mode switcher & active dataset status bar */}
      <div className="flex flex-col gap-4 border-b border-white/15 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Workbench mode"
          className="inline-flex self-start border border-white/20"
        >
          {MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(m.id)}
                className={`border-r border-white/20 px-4 py-2 font-mono text-xs uppercase tracking-[0.14em] transition-colors last:border-r-0 ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-black text-neutral-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
              dataset.dataKind === 'observed'
                ? 'border-white bg-white text-black'
                : 'border-white/30 text-neutral-200'
            }`}
          >
            {dataset.dataKind}
          </span>
          <span className="font-mono text-xs tabular-nums text-neutral-400">
            {filteredPoints.length} / {dataset.points.length} features
          </span>
          <button
            type="button"
            onClick={() => setProvenanceDrawerOpen(true)}
            className="border border-white/25 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-200 transition-colors hover:border-white hover:text-white"
          >
            Source &amp; license
          </button>
          <button
            type="button"
            onClick={() => setMobileControlsOpen((o) => !o)}
            aria-expanded={mobileControlsOpen}
            className="border border-white/25 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-white lg:hidden"
          >
            {mobileControlsOpen ? 'Hide controls' : 'Filters & layers'}
          </button>
        </div>
      </div>

      {/* Active filter chips & reset */}
      <FilterChipsBar
        chips={activeFilterChips}
        onResetAll={() => {
          handleCountryChange('ALL');
          handleResetFilters();
        }}
        summary={`${filteredPoints.length} of ${dataset.points.length} features`}
      />

      <SideDrawer
        open={provenanceDrawerOpen}
        onClose={() => setProvenanceDrawerOpen(false)}
        title="Dataset Provenance & Licensing"
        subtitle={`${dataset.title} · ${dataset.crs}`}
      >
        <ProvenanceCard dataset={dataset} />
      </SideDrawer>

      {/* Prominent fixture / classification banner */}
      {dataset.fixtureBanner && (
        <div
          role="note"
          className="flex flex-wrap items-center justify-between gap-3 border border-white/20 bg-white/[0.04] px-4 py-3 text-xs text-neutral-200"
        >
          <p className="leading-relaxed">
            <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white">
              Fixture notice:
            </span>
            {dataset.fixtureBanner}
          </p>
        </div>
      )}

      {/* Main desktop 12-col grid / stacked mobile layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Controls sidebar */}
        <aside
          aria-label="Data filters and layer controls"
          className={`${
            mobileControlsOpen ? 'block' : 'hidden'
          } space-y-6 border border-white/15 bg-black p-5 lg:col-span-3 lg:block`}
        >
          {/* Country selection */}
          <div>
            <label className="block">
              <span className="eyebrow mb-2 block text-neutral-500">
                Country / Scope
              </span>
              <select
                value={countryId}
                onChange={(e) =>
                  handleCountryChange(
                    e.target.value as ExplorerCountryId | 'ALL',
                  )
                }
                className="select-minimal w-full text-sm"
              >
                <option value="ALL">All 9 Caribbean markets</option>
                {EXPLORER_COUNTRY_IDS.map((id) => {
                  const t = getTerritory(id);
                  return (
                    <option key={id} value={id}>
                      {t?.name ?? id}
                      {id === 'JAM' ? ' (Active)' : ' (Reference)'}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>

          {/* Dataset selection */}
          <div>
            <label className="block">
              <span className="eyebrow mb-2 block text-neutral-500">
                Dataset
              </span>
              <select
                value={datasetId}
                onChange={(e) => handleDatasetChange(e.target.value)}
                className="select-minimal w-full text-sm"
              >
                {WORKBENCH_DATASETS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.shortTitle} [{d.dataKind}]
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Search */}
          <div>
            <label className="block">
              <span className="eyebrow mb-2 block text-neutral-500">
                Search features
              </span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ID, name, parish, category…"
                className="w-full border border-white/22 bg-black px-3 py-2 text-sm text-white placeholder:text-neutral-600 focus:border-white focus:outline-none"
              />
            </label>
          </div>

          {/* Layer toggles */}
          <CollapsiblePanel title="Map layers" compact defaultOpen={false}>
            <div className="space-y-2.5">
              {(
                [
                  ['clusters', 'Point clustering'],
                  ['heatmap', 'Heatmap'],
                  ['hex', 'Hexagonal density'],
                  ['choropleth', 'Country choropleth'],
                  ['boundaries', 'Administrative boundaries (1:10m)'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center justify-between gap-3 text-sm text-neutral-300 hover:text-white"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={layers[key]}
                    onChange={() => toggleLayer(key)}
                    className="h-4 w-4 accent-white"
                  />
                </label>
              ))}
            </div>
          </CollapsiblePanel>

          {/* Geographic & Category filters */}
          <CollapsiblePanel
            title="Geographic & attribute filters"
            compact
            defaultOpen={false}
          >
            <div className="space-y-4">
              <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-neutral-300">
                <span>Restrict to map viewport</span>
                <input
                  type="checkbox"
                  checked={withinViewport}
                  onChange={(e) => setWithinViewport(e.target.checked)}
                  className="h-4 w-4 accent-white"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                  Region / Parish
                </span>
                <select
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className="select-minimal w-full py-2 text-xs"
                >
                  <option value="ALL">All regions</option>
                  {availableRegions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                  Category
                </span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="select-minimal w-full py-2 text-xs"
                >
                  <option value="ALL">All categories</option>
                  {availableCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </CollapsiblePanel>

          {/* Date range */}
          <CollapsiblePanel title="Date range" compact defaultOpen={false}>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block font-mono text-[10px] uppercase text-neutral-500">
                  From
                </span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full border border-white/22 bg-black px-2 py-1.5 font-mono text-[11px] text-white"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-mono text-[10px] uppercase text-neutral-500">
                  To
                </span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full border border-white/22 bg-black px-2 py-1.5 font-mono text-[11px] text-white"
                />
              </label>
            </div>
          </CollapsiblePanel>

          <button
            type="button"
            onClick={handleResetFilters}
            className="w-full border border-white/20 py-2 font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-300 transition-colors hover:border-white hover:text-white"
          >
            Reset filters
          </button>
        </aside>

        {/* Main stage */}
        <div className="min-w-0 space-y-6 lg:col-span-9">
          {mode !== 'download' && (
            <div
              className={
                mode === 'explore'
                  ? 'h-[520px] sm:h-[600px]'
                  : 'h-[360px] sm:h-[420px]'
              }
            >
              <GeospatialMap
                boundariesGeoJson={boundariesGeoJson}
                choroplethGeoJson={choroplethGeoJson}
                points={filteredPoints}
                layers={layers}
                fitBounds={fitBounds}
                selectedFeature={selectedFeature}
                dataKind={dataset.dataKind}
                onSelectFeature={setSelectedFeature}
                onViewportBoundsChange={setViewportBounds}
              />
            </div>
          )}

          {mode === 'explore' && (
            <CollapsiblePanel
              title="Dataset provenance & methodology"
              badge={dataset.dataKind}
              defaultOpen={false}
            >
              <ProvenanceCard dataset={dataset} />
            </CollapsiblePanel>
          )}

          {mode === 'analyze' && (
            <div className="space-y-6">
              {/* Summary metrics strip */}
              <dl className="grid grid-cols-2 gap-px border border-white/15 bg-white/15 sm:grid-cols-4">
                <MetricCell
                  term="Filtered features"
                  value={String(filteredPoints.length)}
                />
                <MetricCell
                  term={`Mean ${dataset.metricLabel}`}
                  value={
                    meanMetric !== null ? `${meanMetric} ${dataset.unit}` : '—'
                  }
                />
                <MetricCell
                  term="Time periods"
                  value={String(timeSeries.length)}
                />
                <MetricCell
                  term="Classification"
                  value={dataset.dataKind.toUpperCase()}
                />
              </dl>

              {/* ECharts visualizations */}
              <div className="grid gap-6 xl:grid-cols-2">
                <div className="border border-white/15 bg-black p-5">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <p className="eyebrow text-neutral-400">
                      Time series · Monthly
                    </p>
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                      {dataset.dataKind}
                    </span>
                  </div>
                  <TimeSeriesChart
                    data={timeSeries}
                    metricLabel={dataset.metricLabel}
                    isFixture={dataset.isFixture}
                  />
                </div>

                <div className="border border-white/15 bg-black p-5">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <p className="eyebrow text-neutral-400">
                      Category breakdown
                    </p>
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                      {dataset.dataKind}
                    </span>
                  </div>
                  <CategoryBreakdownChart
                    data={categoryBreakdown}
                    isFixture={dataset.isFixture}
                  />
                </div>
              </div>

              {/* Attribute table */}
              <CollapsiblePanel
                title="Attribute table"
                subtitle="Click any row to locate on map"
                badge={`${filteredPoints.length} rows`}
                defaultOpen={false}
              >
                <AttributeTable
                  features={filteredPoints}
                  selectedId={selectedFeature?.id ?? null}
                  onSelect={(feature) => setSelectedFeature(feature)}
                />
              </CollapsiblePanel>

              <CollapsiblePanel
                title="Dataset provenance & methodology"
                badge={dataset.dataKind}
                defaultOpen={false}
              >
                <ProvenanceCard dataset={dataset} />
              </CollapsiblePanel>
            </div>
          )}

          {mode === 'download' && (
            <DownloadPanel dataset={dataset} filteredPoints={filteredPoints} />
          )}
        </div>
      </div>
    </div>
  );
}

function MetricCell({ term, value }: { term: string; value: string }) {
  return (
    <div className="bg-black p-4">
      <dt className="eyebrow text-neutral-500">{term}</dt>
      <dd className="mt-2 font-mono text-lg font-medium tabular-nums text-white">
        {value}
      </dd>
    </div>
  );
}
