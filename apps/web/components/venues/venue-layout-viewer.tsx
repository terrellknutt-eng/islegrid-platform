'use client';

import { useCallback, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { getVenueThemePalette } from '@islegrid/maps';
import {
  validateVenueLayoutInput,
  type VenueInfoPoint,
  type VenueLayerKey,
  type VenueLayoutInput,
  type VenueThemePreset,
  type VenueViewerMode,
} from '@islegrid/sdk';
import { CollapsiblePanel } from '@/components/collapsible-panel';
import { VenuePlan2D } from './venue-plan-2d';

const VenueScene3D = dynamic(
  () => import('./venue-scene-3d').then((m) => m.VenueScene3D),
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

const VenueGeoContext = dynamic(
  () => import('./venue-geo-context').then((m) => m.VenueGeoContext),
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

export interface VenueLayoutViewerProps {
  venue: VenueLayoutInput;
  theme?: VenueThemePreset;
  initialMode?: VenueViewerMode;
  allowThemeSwitch?: boolean;
  className?: string;
}

const LAYER_LABELS: ReadonlyArray<{
  key: VenueLayerKey;
  label: string;
  swatchKey:
    | 'boundary'
    | 'stage'
    | 'entrance'
    | 'bathroom'
    | 'parking'
    | 'exit'
    | 'accessibility'
    | 'density';
}> = [
  {
    key: 'footprint',
    label: 'Building footprint & boundary',
    swatchKey: 'boundary',
  },
  { key: 'zones', label: 'Zones (stage, GA, VIP, bars)', swatchKey: 'stage' },
  { key: 'entrances', label: 'Entrances & gates', swatchKey: 'entrance' },
  { key: 'bathrooms', label: 'Bathrooms', swatchKey: 'bathroom' },
  { key: 'parking', label: 'Parking areas', swatchKey: 'parking' },
  { key: 'emergencyExits', label: 'Emergency exits', swatchKey: 'exit' },
  {
    key: 'accessibility',
    label: 'Accessibility features',
    swatchKey: 'accessibility',
  },
  {
    key: 'crowdDensity',
    label: 'Aggregated crowd density',
    swatchKey: 'density',
  },
];

export function VenueLayoutViewer({
  venue,
  theme: initialTheme = 'islegrid',
  initialMode = '3d',
  allowThemeSwitch = true,
  className = '',
}: VenueLayoutViewerProps) {
  const [mode, setMode] = useState<VenueViewerMode>(initialMode);
  const [theme, setTheme] = useState<VenueThemePreset>(initialTheme);
  const [webglFallbackNote, setWebglFallbackNote] = useState<string | null>(
    null,
  );
  const [selectedInfo, setSelectedInfo] = useState<VenueInfoPoint | null>(null);
  const [layers, setLayers] = useState<Record<VenueLayerKey, boolean>>({
    footprint: true,
    zones: true,
    entrances: true,
    bathrooms: true,
    parking: true,
    emergencyExits: true,
    accessibility: true,
    crowdDensity: false,
  });

  const validation = useMemo(() => validateVenueLayoutInput(venue), [venue]);
  const palette = useMemo(() => getVenueThemePalette(theme), [theme]);

  const handleWebGLError = useCallback(() => {
    setMode('2d');
    setWebglFallbackNote(
      'WebGL context could not be initialized — switched to the 2D SVG plan.',
    );
  }, []);

  const toggleLayer = useCallback((key: VenueLayerKey) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const swatchColor = (key: (typeof LAYER_LABELS)[number]['swatchKey']) => {
    switch (key) {
      case 'boundary':
        return palette.boundary;
      case 'stage':
        return palette.zoneColors.stage;
      case 'entrance':
        return palette.markers.entrance;
      case 'bathroom':
        return palette.markers.bathroom;
      case 'parking':
        return palette.parking;
      case 'exit':
        return palette.markers.emergencyExit;
      case 'accessibility':
        return palette.markers.accessibility;
      case 'density':
        return palette.densityHigh;
    }
  };

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Prominent Fictional & Provenance Banner */}
      {(venue.isFictional || venue.dataKind === 'synthetic') && (
        <div
          role="note"
          className="border border-white/30 bg-white/[0.05] p-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="border border-white bg-white px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-black">
                {venue.isFictional ? 'Fictional demo' : venue.dataKind}
              </span>
              <span className="border border-dashed border-white/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-200">
                {venue.dataKind}
              </span>
              <span className="font-mono text-[11px] text-neutral-300">
                {venue.venueId} · {venue.location.countryIso}
                {venue.location.parish ? ` / ${venue.location.parish}` : ''}
              </span>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
              Procedural geometry
            </span>
          </div>
          {venue.fictionalDisclaimer && (
            <p className="mt-2 leading-relaxed text-neutral-300">
              {venue.fictionalDisclaimer}
            </p>
          )}
        </div>
      )}

      {/* Safety-Critical Operator Approval Banner */}
      {!venue.operatorApproval.approved && (
        <div
          role="alert"
          className="border border-red-500/50 bg-red-950/20 px-4 py-3 text-xs text-neutral-200"
        >
          <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.14em] text-red-400">
            Safety notice:
          </span>
          {venue.operatorApproval.safetyNote}
        </div>
      )}

      {webglFallbackNote && (
        <div
          role="status"
          className="border border-white/25 bg-black px-4 py-2.5 font-mono text-[11px] text-neutral-300"
        >
          {webglFallbackNote}
        </div>
      )}

      {/* Mode Switcher + Theme Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-4">
        <div
          role="tablist"
          aria-label="Venue visualization mode"
          className="inline-flex border border-white/20"
        >
          {(
            [
              ['3d', '3D Three.js'],
              ['2d', '2D Fallback Plan'],
              ['map', 'MapLibre Context'],
            ] as const
          ).map(([id, label]) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(id)}
                className={`border-r border-white/20 px-3.5 py-2 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors last:border-r-0 ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-black text-neutral-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {allowThemeSwitch && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
              Theme
            </span>
            <div className="inline-flex border border-white/20">
              {(
                [
                  ['islegrid', 'ISLE GRID'],
                  ['jamaicahub', 'JamaicaHub'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={theme === preset}
                  onClick={() => setTheme(preset)}
                  className={`border-r border-white/20 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] last:border-r-0 ${
                    theme === preset
                      ? 'bg-white text-black'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Stage + Inspector & Layer Controls */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="h-[440px] sm:h-[540px] lg:col-span-8">
          {mode === '3d' && (
            <VenueScene3D
              venue={venue}
              layers={layers}
              theme={theme}
              selectedId={selectedInfo?.id ?? null}
              onSelectInfo={setSelectedInfo}
              onWebGLError={handleWebGLError}
            />
          )}
          {mode === '2d' && (
            <VenuePlan2D
              venue={venue}
              layers={layers}
              theme={theme}
              selectedId={selectedInfo?.id ?? null}
              onSelectInfo={setSelectedInfo}
            />
          )}
          {mode === 'map' && (
            <VenueGeoContext
              venue={venue}
              layers={layers}
              theme={theme}
              onSelectInfo={setSelectedInfo}
            />
          )}
        </div>

        <aside className="space-y-4 lg:col-span-4">
          {/* Information Point Inspector */}
          <section className="border border-white/15 bg-black p-4">
            <div className="flex items-center justify-between gap-2 border-b border-white/12 pb-2.5">
              <p className="eyebrow text-neutral-300">Information point</p>
              {selectedInfo && (
                <button
                  type="button"
                  onClick={() => setSelectedInfo(null)}
                  className="font-mono text-[10px] uppercase text-neutral-400 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            {selectedInfo ? (
              <div className="mt-3 space-y-3 text-xs">
                <div>
                  <p className="font-medium text-white">{selectedInfo.title}</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase text-neutral-400">
                    {selectedInfo.subtitle}
                  </p>
                </div>

                {selectedInfo.safetyWarning && (
                  <p className="border border-red-500/40 bg-red-950/20 px-2.5 py-2 text-[11px] text-red-300">
                    {selectedInfo.safetyWarning}
                  </p>
                )}

                <dl className="divide-y divide-white/10">
                  {selectedInfo.details.map((row) => (
                    <div
                      key={row.label}
                      className="flex justify-between gap-3 py-1.5"
                    >
                      <dt className="text-neutral-500">{row.label}</dt>
                      <dd className="text-right font-mono text-[11px] text-neutral-200">
                        {row.value}
                      </dd>
                    </div>
                  ))}
                  {selectedInfo.coordinates && (
                    <div className="flex justify-between gap-3 py-1.5">
                      <dt className="text-neutral-500">EPSG:4326</dt>
                      <dd className="font-mono text-[11px] text-neutral-300">
                        {selectedInfo.coordinates[0].toFixed(5)},{' '}
                        {selectedInfo.coordinates[1].toFixed(5)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            ) : (
              <p className="mt-3 text-xs leading-relaxed text-neutral-500">
                Select any zone, entrance gate, bathroom, parking area,
                emergency exit, accessibility marker, or density cell in the
                viewer to inspect its details.
              </p>
            )}
          </section>

          {/* Collapsible Layer Controls */}
          <CollapsiblePanel
            title="Layers"
            badge={`${Object.values(layers).filter(Boolean).length} / ${LAYER_LABELS.length}`}
            compact
            defaultOpen={true}
          >
            <div className="space-y-2.5 text-xs">
              {LAYER_LABELS.map(({ key, label, swatchKey }) => {
                const disabled = key === 'crowdDensity' && !venue.crowdDensity;
                return (
                  <label
                    key={key}
                    className={`flex items-center justify-between gap-3 ${
                      disabled
                        ? 'cursor-not-allowed text-neutral-600'
                        : 'cursor-pointer text-neutral-300 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="inline-block h-2.5 w-2.5 shrink-0 border border-white/30"
                        style={{ backgroundColor: swatchColor(swatchKey) }}
                      />
                      <span>{label}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={layers[key] && !disabled}
                      disabled={disabled}
                      onChange={() => toggleLayer(key)}
                      className="h-4 w-4 accent-white"
                    />
                  </label>
                );
              })}
            </div>
          </CollapsiblePanel>

          {/* Collapsible Schema & Validation Metadata */}
          <CollapsiblePanel
            title="Venue provenance & validation"
            badge={validation.valid ? 'Schema valid' : 'Invalid'}
            compact
            defaultOpen={false}
          >
            <dl className="divide-y divide-white/10 text-xs">
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-neutral-500">Source</dt>
                <dd className="text-right text-neutral-300">{venue.source}</dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-neutral-500">License</dt>
                <dd className="text-right text-neutral-300">{venue.license}</dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-neutral-500">GLB / glTF URL</dt>
                <dd className="font-mono text-[11px] text-neutral-300">
                  {venue.modelUrl ?? 'Procedural geometry'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-neutral-500">Operator approval</dt>
                <dd className="font-mono text-[11px] text-neutral-300">
                  {venue.operatorApproval.approved ? 'Approved' : 'Unapproved'}
                </dd>
              </div>
            </dl>
            {validation.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-white/10 pt-2.5 text-[11px] text-neutral-400">
                {validation.warnings.map((w) => (
                  <li key={w}>• {w}</li>
                ))}
              </ul>
            )}
          </CollapsiblePanel>
        </aside>
      </div>
    </div>
  );
}
