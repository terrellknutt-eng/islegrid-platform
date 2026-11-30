'use client';

import { useMemo, useState } from 'react';
import { DotMatrixCanvas } from '@/components/dot-matrix-canvas';
import { CountryVectorMap } from './country-vector-map';
import { isExplorerCountryId } from '@/lib/explorer/config';
import type {
  CountryDashboardResponse,
  CountryDataset,
  DatasetCategoryId,
  ExplorerCountryId,
} from '@/lib/explorer/types';
import { getTerritory } from '@/lib/geo/caribbean';
import { formatLonLat, padBBox } from '@/lib/geo/geometry';

const nf = new Intl.NumberFormat('en-US');

export type SimulationMode = 'normal' | 'loading' | 'error';

interface CountryDashboardProps {
  dashboard: CountryDashboardResponse | null;
  loading: boolean;
  error: string | null;
  selectedId: ExplorerCountryId;
  positionLabel: string;
  onStep: (delta: number) => void;
  onSelectCountry: (id: ExplorerCountryId) => void;
  onRetry: () => void;
  simulationMode: SimulationMode;
  onSimulationModeChange: (mode: SimulationMode) => void;
}

export function CountryDashboard({
  dashboard,
  loading,
  error,
  selectedId,
  positionLabel,
  onStep,
  onSelectCountry,
  onRetry,
  simulationMode,
  onSimulationModeChange,
}: CountryDashboardProps) {
  const [mapMode, setMapMode] = useState<'dot-matrix' | 'vector'>('dot-matrix');
  const [categoryState, setCategoryState] = useState<{
    countryId: ExplorerCountryId;
    category: DatasetCategoryId | 'all';
  }>({ countryId: selectedId, category: 'all' });
  const [hoveredMapId, setHoveredMapId] = useState<string | null>(null);

  const activeCategory =
    categoryState.countryId === selectedId ? categoryState.category : 'all';
  const setActiveCategory = (category: DatasetCategoryId | 'all') =>
    setCategoryState({ countryId: selectedId, category });

  const territory = getTerritory(selectedId);

  const matrixView = useMemo(
    () => ({
      bbox: territory
        ? padBBox(territory.bbox, 0.14, 0.45)
        : padBBox([-78.4, 17.7, -76.2, 18.5], 0.14, 0.45),
      activeId: selectedId,
      focus: true,
    }),
    [selectedId, territory],
  );

  const hoveredExplorerTerritory =
    hoveredMapId &&
    hoveredMapId !== selectedId &&
    isExplorerCountryId(hoveredMapId)
      ? getTerritory(hoveredMapId)
      : undefined;

  const filteredDatasets = useMemo(() => {
    if (!dashboard) return [];
    if (activeCategory === 'all') return dashboard.datasets;
    return dashboard.datasets.filter((d) => d.category === activeCategory);
  }, [dashboard, activeCategory]);

  return (
    <div aria-busy={loading} className="min-w-0">
      {/* Top country header & step controls */}
      <div className="flex flex-wrap items-end justify-between gap-6 border-b border-white/12 pb-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <p className="eyebrow text-neutral-500">
              {territory?.group ?? 'Caribbean'}
              {territory?.iso && (
                <span className="ml-3 font-mono text-neutral-400">
                  {territory.iso}
                </span>
              )}
            </p>
            {dashboard && !loading && !error && (
              <span
                className={`border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
                  dashboard.country.marketStatus === 'active'
                    ? 'border-white bg-white text-black'
                    : 'border-white/25 text-neutral-400'
                }`}
              >
                {dashboard.country.marketStatus === 'active'
                  ? 'Active market'
                  : 'Coming soon'}
              </span>
            )}
          </div>
          <h3 className="mt-3 text-[clamp(2rem,4.4vw,3.5rem)] font-medium leading-none tracking-[-0.035em] text-white">
            {territory?.name ?? selectedId}
          </h3>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className="mr-3 hidden font-mono text-xs tabular-nums text-neutral-500 sm:inline">
            {positionLabel}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onStep(-1)}
            aria-label="Previous country"
          >
            ←
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onStep(1)}
            aria-label="Next country"
          >
            →
          </button>
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <DashboardSkeleton countryName={territory?.name ?? selectedId} />
      )}

      {/* Error state */}
      {!loading && error && (
        <div
          role="alert"
          className="mt-8 border border-white/25 bg-black p-6 sm:p-8"
        >
          <p className="eyebrow text-neutral-400">Request failed</p>
          <p className="mt-3 text-lg font-medium tracking-[-0.02em] text-white">
            Unable to load dashboard for {territory?.name ?? selectedId}.
          </p>
          <p className="mt-2 max-w-xl font-mono text-xs leading-relaxed text-neutral-400">
            {error}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={onRetry} className="btn btn-light">
              Retry request
            </button>
            {simulationMode === 'error' && (
              <button
                type="button"
                onClick={() => onSimulationModeChange('normal')}
                className="btn btn-outline-dark"
              >
                Return to normal mock mode
              </button>
            )}
          </div>
        </div>
      )}

      {/* Loaded dashboard */}
      {!loading && !error && dashboard && (
        <div className="mt-8 space-y-12">
          {/* Interactive Map Panel */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4">
              <p className="eyebrow text-neutral-500">
                Licensed boundary map · Natural Earth 1:10m
              </p>
              <div
                role="group"
                aria-label="Map view mode"
                className="inline-flex border border-white/18"
              >
                <button
                  type="button"
                  aria-pressed={mapMode === 'dot-matrix'}
                  onClick={() => setMapMode('dot-matrix')}
                  className={`px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors ${
                    mapMode === 'dot-matrix'
                      ? 'bg-white text-black'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Dot-Matrix
                </button>
                <button
                  type="button"
                  aria-pressed={mapMode === 'vector'}
                  onClick={() => setMapMode('vector')}
                  className={`border-l border-white/18 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors ${
                    mapMode === 'vector'
                      ? 'bg-white text-black'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Vector
                </button>
              </div>
            </div>

            <div className="relative border-y border-white/12">
              <div className="relative aspect-[4/3] sm:aspect-[16/9]">
                {mapMode === 'dot-matrix' ? (
                  <>
                    <DotMatrixCanvas
                      view={matrixView}
                      padding={3}
                      density={1.05}
                      label={`Dot-matrix boundary map of ${dashboard.country.name}`}
                      className={`absolute inset-0 h-full w-full ${
                        hoveredExplorerTerritory ? 'cursor-pointer' : ''
                      }`}
                      onHover={setHoveredMapId}
                      onSelect={(id) => {
                        if (isExplorerCountryId(id)) onSelectCountry(id);
                      }}
                    />
                    <p
                      aria-hidden="true"
                      className={`pointer-events-none absolute right-0 top-3 font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-400 transition-opacity duration-200 ${
                        hoveredExplorerTerritory ? 'opacity-100' : 'opacity-0'
                      }`}
                    >
                      {hoveredExplorerTerritory
                        ? `${hoveredExplorerTerritory.name} →`
                        : ''}
                    </p>
                    <p className="pointer-events-none absolute bottom-3 left-0 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-600">
                      Dot-Matrix · EPSG:4326 ·{' '}
                      {formatLonLat(dashboard.coverage.centroid)}
                    </p>
                  </>
                ) : (
                  <CountryVectorMap countryId={selectedId} />
                )}
              </div>
            </div>
          </div>

          {/* Geographic Coverage & Last Update */}
          <div>
            <p className="eyebrow text-neutral-500">
              Geographic coverage &amp; status
            </p>
            <p className="mt-3 max-w-2xl text-[0.9375rem] leading-relaxed text-neutral-300">
              {dashboard.coverage.notes}
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4">
              <Datum term="Coverage" value={dashboard.coverage.scope} />
              <Datum
                term="Last update"
                value={dashboard.lastUpdated ?? 'No dataset available'}
                mono={Boolean(dashboard.lastUpdated)}
              />
              <Datum
                term="Centroid"
                value={formatLonLat(dashboard.coverage.centroid)}
                mono
              />
              <Datum
                term="Area (1:10m approx.)"
                value={`≈ ${nf.format(dashboard.coverage.areaKm2Approx)} km²`}
                mono
              />
            </dl>
            <dl className="mt-6 grid grid-cols-1 gap-x-6 gap-y-4 border-t border-white/10 pt-5 sm:grid-cols-3">
              <div>
                <dt className="eyebrow text-neutral-600">
                  Bounding box (W, S, E, N)
                </dt>
                <dd className="mt-1.5 font-mono text-xs tabular-nums text-neutral-400">
                  {dashboard.coverage.bbox.map((n) => n.toFixed(2)).join(', ')}
                </dd>
              </div>
              <div>
                <dt className="eyebrow text-neutral-600">Reference CRS</dt>
                <dd className="mt-1.5 font-mono text-xs text-neutral-400">
                  {dashboard.coverage.crs} · {dashboard.coverage.polygonsAt10m}{' '}
                  {dashboard.coverage.polygonsAt10m === 1
                    ? 'polygon'
                    : 'polygons'}
                </dd>
              </div>
              <div>
                <dt className="eyebrow text-neutral-600">
                  Boundary provenance
                </dt>
                <dd className="mt-1.5 font-mono text-xs text-neutral-400">
                  {dashboard.coverage.boundaryDataKind} · Public domain
                </dd>
              </div>
            </dl>
          </div>

          {/* Categories */}
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <p className="eyebrow text-neutral-500">Categories</p>
              {activeCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-400 transition-colors hover:text-white"
                >
                  Show all
                </button>
              )}
            </div>
            <div
              role="group"
              aria-label="Filter datasets by category"
              className="mt-4 grid grid-cols-2 gap-px border border-white/12 bg-white/12 sm:grid-cols-3 lg:grid-cols-6"
            >
              <button
                type="button"
                aria-pressed={activeCategory === 'all'}
                onClick={() => setActiveCategory('all')}
                className={`flex flex-col justify-between p-3.5 text-left transition-colors ${
                  activeCategory === 'all'
                    ? 'bg-white text-black'
                    : 'bg-black text-neutral-300 hover:bg-neutral-950 hover:text-white'
                }`}
              >
                <span className="text-xs font-medium">All categories</span>
                <span
                  className={`mt-2 font-mono text-[10px] uppercase tracking-[0.12em] ${
                    activeCategory === 'all'
                      ? 'text-neutral-700'
                      : 'text-neutral-500'
                  }`}
                >
                  {dashboard.country.availableDatasetCount > 0
                    ? `${dashboard.country.availableDatasetCount} available`
                    : 'Coming soon'}
                </span>
              </button>
              {dashboard.categories.map((cat) => {
                const selected = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`flex flex-col justify-between p-3.5 text-left transition-colors ${
                      selected
                        ? 'bg-white text-black'
                        : 'bg-black text-neutral-300 hover:bg-neutral-950 hover:text-white'
                    }`}
                  >
                    <span className="text-xs font-medium">{cat.label}</span>
                    <span
                      className={`mt-2 font-mono text-[10px] uppercase tracking-[0.12em] ${
                        selected
                          ? 'text-neutral-700'
                          : cat.availableCount > 0
                            ? 'text-neutral-300'
                            : 'text-neutral-600'
                      }`}
                    >
                      {cat.statusLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Available Datasets */}
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-white/15 pb-3">
              <p className="eyebrow text-neutral-500">Available datasets</p>
              <p className="font-mono text-[11px] text-neutral-500">
                {filteredDatasets.length === 0
                  ? '0 records'
                  : `${filteredDatasets.length} ${
                      filteredDatasets.length === 1 ? 'entry' : 'entries'
                    }`}
              </p>
            </div>

            {filteredDatasets.length === 0 ? (
              <div className="border-b border-white/12 py-10">
                <p className="text-base font-medium text-white">
                  No dataset available
                </p>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-neutral-500">
                  {dashboard.country.marketStatus === 'coming_soon'
                    ? `${dashboard.country.name} is scheduled for future onboarding. Only the observed 1:10m reference boundary is currently displayed on the map above.`
                    : 'No datasets are published in this category yet.'}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-white/12 border-b border-white/12">
                {filteredDatasets.map((dataset) => (
                  <DatasetRow key={dataset.id} dataset={dataset} />
                ))}
              </ul>
            )}
          </div>

          {/* Maps catalogue */}
          <div>
            <p className="eyebrow border-b border-white/15 pb-3 text-neutral-500">
              Maps
            </p>
            <div className="mt-4 grid gap-6 sm:grid-cols-3">
              {dashboard.maps.map((layer) => {
                const interactive =
                  layer.mode === 'dot-matrix' || layer.mode === 'vector';
                const isCurrent = interactive && mapMode === layer.mode;
                return (
                  <div
                    key={layer.id}
                    className="flex flex-col justify-between border-t border-white/12 pt-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-medium text-white">
                          {layer.title}
                        </h4>
                        <span
                          className={`font-mono text-[10px] uppercase tracking-[0.14em] ${
                            layer.availability === 'available'
                              ? 'text-neutral-300'
                              : 'text-neutral-600'
                          }`}
                        >
                          {layer.availability === 'available'
                            ? 'Available'
                            : 'Coming soon'}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-neutral-500">
                        {layer.description}
                      </p>
                    </div>
                    {interactive && (
                      <button
                        type="button"
                        onClick={() =>
                          setMapMode(layer.mode as 'dot-matrix' | 'vector')
                        }
                        className={`mt-4 self-start font-mono text-[11px] uppercase tracking-[0.12em] transition-colors ${
                          isCurrent
                            ? 'text-white underline underline-offset-4'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {isCurrent ? 'Viewing now' : 'Switch to view →'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mock API transparency & QA state controls */}
      <div className="mt-10 border-t border-white/12 pt-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-mono text-[11px] text-neutral-400">
              <span className="border border-white/20 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-neutral-300">
                Mock API
              </span>
              <span className="ml-2.5 text-neutral-500">
                GET{' '}
                {dashboard?.endpoint ??
                  `/v1/countries/${territory?.iso ?? selectedId}/dashboard`}
              </span>
            </p>
            <p className="mt-2 max-w-2xl text-xs leading-relaxed text-neutral-600">
              {dashboard?.mockNotice ??
                'Temporary mock API response structured for later replacement by the ISLE GRID backend.'}
            </p>
          </div>
          <div
            role="group"
            aria-label="Mock API response state"
            className="flex shrink-0 items-center gap-1 self-start sm:self-center"
          >
            <span className="mr-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-600">
              State
            </span>
            {(['normal', 'loading', 'error'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={simulationMode === mode}
                onClick={() => onSimulationModeChange(mode)}
                className={`border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${
                  simulationMode === mode
                    ? 'border-white bg-white text-black'
                    : 'border-white/15 text-neutral-500 hover:border-white/40 hover:text-neutral-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function DatasetRow({ dataset }: { dataset: CountryDataset }) {
  const statusText =
    dataset.availability === 'available'
      ? 'Available'
      : dataset.availability === 'onboarding'
        ? 'Onboarding'
        : 'Coming soon';

  return (
    <li className="py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h4 className="text-[1rem] font-medium tracking-[-0.01em] text-white">
            {dataset.title}
          </h4>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-neutral-400">
            {dataset.summary}
          </p>
        </div>
        <span
          className={`shrink-0 border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
            dataset.availability === 'available'
              ? 'border-white/40 text-white'
              : 'border-white/15 text-neutral-500'
          }`}
        >
          {statusText}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-[11px] text-neutral-500 sm:grid-cols-5">
        <div>
          <dt className="text-[10px] uppercase tracking-[0.12em] text-neutral-600">
            Provenance
          </dt>
          <dd className="mt-0.5 text-neutral-300">{dataset.dataKind}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-[0.12em] text-neutral-600">
            Format
          </dt>
          <dd className="mt-0.5">
            {dataset.geometry} · {dataset.format}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-[0.12em] text-neutral-600">
            Coverage
          </dt>
          <dd className="mt-0.5 text-neutral-400">{dataset.coverage}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-[0.12em] text-neutral-600">
            CRS
          </dt>
          <dd className="mt-0.5">{dataset.crs}</dd>
        </div>
        <div>
          <dt className="text-[10px] uppercase tracking-[0.12em] text-neutral-600">
            Last update
          </dt>
          <dd className="mt-0.5 tabular-nums">
            {dataset.lastUpdated ?? 'Not published'}
          </dd>
        </div>
      </dl>
    </li>
  );
}

function Datum({
  term,
  value,
  mono,
}: {
  term: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="border-t border-white/12 pt-4">
      <dt className="eyebrow text-neutral-500">{term}</dt>
      <dd
        className={`mt-2 text-[0.9375rem] text-neutral-100 ${
          mono ? 'font-mono text-[0.8125rem] tabular-nums' : ''
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function DashboardSkeleton({ countryName }: { countryName: string }) {
  return (
    <div role="status" aria-live="polite" className="mt-8 space-y-10">
      <span className="sr-only">Loading dashboard for {countryName}</span>
      <div className="border-y border-white/12 py-4">
        <div className="aspect-[4/3] w-full bg-neutral-950 motion-safe:animate-pulse sm:aspect-[16/9]" />
      </div>
      <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="border-t border-white/12 pt-4">
            <div className="h-2.5 w-16 bg-neutral-900 motion-safe:animate-pulse" />
            <div className="mt-3 h-4 w-28 bg-neutral-900 motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
      <div className="space-y-4 border-t border-white/12 pt-6">
        <div className="h-3 w-32 bg-neutral-900 motion-safe:animate-pulse" />
        <div className="h-14 w-full bg-neutral-950 motion-safe:animate-pulse" />
        <div className="h-14 w-full bg-neutral-950 motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
