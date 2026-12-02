'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DotMatrixCanvas, usePrefersReducedMotion } from './dot-matrix-canvas';
import { FEATURED_IDS, REGION_BBOX, getTerritory } from '@/lib/geo/caribbean';
import type { DotMatrixEngine } from '@/lib/geo/dot-matrix-engine';
import { formatLonLat, padBBox } from '@/lib/geo/geometry';
import { selectTerritory } from '@/lib/territory-selection';

const CYCLE_MS = 4800;
const HERO_BBOX = padBBox(REGION_BBOX, 0.01);
const LATITUDES = [10, 15, 20, 25];
const LONGITUDES = [-85, -80, -75, -70, -65, -60];

type HeroMapMode = 'morph' | 'region';

interface Overlay {
  width: number;
  height: number;
  marker: [number, number] | null;
  lat: { value: number; y: number }[];
  lon: { value: number; x: number }[];
}

const nf = new Intl.NumberFormat('en-US');

export function Hero() {
  const reducedMotion = usePrefersReducedMotion();
  const [index, setIndex] = useState(0);
  const [mapMode, setMapMode] = useState<HeroMapMode>('morph');
  const [hovered, setHovered] = useState<string | null>(null);
  const [userPaused, setUserPaused] = useState(false);
  const [engine, setEngine] = useState<DotMatrixEngine | null>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);

  const paused =
    userPaused || reducedMotion || (mapMode === 'region' && hovered !== null);
  const activeId =
    (mapMode === 'region' ? hovered : null) ?? FEATURED_IDS[index] ?? 'JAM';
  const territory = getTerritory(activeId);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(
      () => setIndex((i) => (i + 1) % FEATURED_IDS.length),
      CYCLE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [index, paused]);

  const view = useMemo(() => {
    if (mapMode === 'morph' && territory) {
      return {
        bbox: padBBox(territory.bbox, 0.16, 0.42),
        activeId: territory.id,
        focus: true,
      };
    }
    return { bbox: HERO_BBOX, activeId, focus: false };
  }, [mapMode, territory, activeId]);

  const handleLayout = useCallback((next: DotMatrixEngine) => {
    setEngine(next);
    setLayoutVersion((v) => v + 1);
  }, []);

  const overlay = useMemo<Overlay | null>(() => {
    void layoutVersion;
    if (!engine) return null;
    const { width, height } = engine.size;
    if (!width) return null;
    return {
      width,
      height,
      marker: territory ? engine.project(territory.centroid) : null,
      lat: LATITUDES.map((value) => ({
        value,
        y: engine.project([-70, value])[1],
      })).filter((l) => l.y > 12 && l.y < height - 12),
      lon: LONGITUDES.map((value) => ({
        value,
        x: engine.project([value, 18])[0],
      })).filter((l) => l.x > 24 && l.x < width - 24),
    };
  }, [engine, layoutVersion, territory]);

  const onSelect = useCallback(
    (id: string) => {
      selectTerritory(id);
      document
        .getElementById('explore')
        ?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    },
    [reducedMotion],
  );

  return (
    <section
      id="top"
      className="relative overflow-hidden bg-black pt-28 text-white sm:pt-36 lg:pt-44"
    >
      <div className="container-page">
        <p className="eyebrow text-neutral-500">
          Caribbean spatial intelligence
        </p>
        <div className="mt-6 grid gap-y-10 lg:mt-8 lg:grid-cols-12 lg:gap-x-8">
          <h1 className="display text-[clamp(3.1rem,10.5vw,9.25rem)] lg:col-span-8">
            The Caribbean,
            <br />
            quantified.
          </h1>
          <div className="lg:col-span-4 lg:self-end lg:pb-3">
            <p className="max-w-[22rem] text-[1.0625rem] leading-relaxed text-neutral-400 sm:text-lg">
              Explore the region through maps, data and spatial intelligence.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#explore" className="btn btn-light">
                Explore the region
                <span aria-hidden="true">→</span>
              </a>
              <a href="#developers" className="btn btn-outline-dark">
                Developer API
              </a>
            </div>
          </div>
        </div>
      </div>

      <div className="container-page mt-16 sm:mt-20 lg:mt-24">
        <div className="relative border-t border-white/12 pt-6 sm:pt-8">
          <div className="relative aspect-[4/3] sm:aspect-auto sm:h-[clamp(380px,60vh,760px)]">
            <DotMatrixCanvas
              view={view}
              padding={2}
              label={`Dot-matrix map of the Caribbean islands, highlighting ${territory?.name ?? 'the region'}.`}
              className={`absolute inset-0 h-full w-full ${hovered ? 'cursor-pointer' : ''}`}
              onHover={setHovered}
              onSelect={onSelect}
              onLayout={handleLayout}
            />
            {overlay && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              >
                {overlay.lat.map((l) => (
                  <span
                    key={`lat${l.value}`}
                    className="tick absolute right-0 hidden -translate-y-1/2 sm:flex"
                    style={{ top: l.y }}
                  >
                    {l.value}°N
                  </span>
                ))}
                {overlay.lon.map((l) => (
                  <span
                    key={`lon${l.value}`}
                    className="tick absolute -top-1 hidden -translate-x-1/2 -translate-y-full sm:block"
                    style={{ left: l.x }}
                  >
                    {Math.abs(l.value)}°W
                  </span>
                ))}
                {overlay.marker && territory && (
                  <span
                    key={territory.id}
                    className="marker absolute"
                    style={{ left: overlay.marker[0], top: overlay.marker[1] }}
                  >
                    <span className="marker-line" />
                    <span className="marker-label">{territory.iso}</span>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between lg:absolute lg:bottom-6 lg:left-0 lg:mt-0 lg:flex-col lg:items-start">
            <div className="min-h-[5.5rem]">
              <p className="eyebrow text-neutral-500">
                {hovered ? 'Pointer' : 'Now viewing'}
                <span className="ml-3 tabular-nums text-neutral-600">
                  {String(index + 1).padStart(2, '0')} /{' '}
                  {String(FEATURED_IDS.length).padStart(2, '0')}
                </span>
              </p>
              <p className="mt-3 text-2xl tracking-tight text-white sm:text-[1.75rem]">
                {territory?.name}
              </p>
              {territory && (
                <p className="mt-1.5 font-mono text-xs tabular-nums text-neutral-400">
                  {formatLonLat(territory.centroid)}
                  <span className="mx-2 text-neutral-700">/</span>≈{' '}
                  {nf.format(territory.areaKm2)} km²
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div
                className="flex gap-1"
                role="group"
                aria-label="Featured territories"
              >
                {FEATURED_IDS.map((id, i) => {
                  const t = getTerritory(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setIndex(i);
                        setUserPaused(true);
                      }}
                      aria-label={`Show ${t?.name ?? id}`}
                      aria-pressed={i === index}
                      className="group flex h-6 items-center"
                    >
                      <span
                        className={`block h-px w-4 transition-colors duration-300 sm:w-5 ${
                          i === index
                            ? 'bg-white'
                            : 'bg-white/20 group-hover:bg-white/50'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              {!reducedMotion && (
                <button
                  type="button"
                  onClick={() => setUserPaused((p) => !p)}
                  className="eyebrow text-neutral-400 transition-colors hover:text-white"
                  aria-label={
                    userPaused
                      ? 'Resume territory cycle'
                      : 'Pause territory cycle'
                  }
                >
                  {userPaused ? 'Play' : 'Pause'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setMapMode((m) => (m === 'morph' ? 'region' : 'morph'))
                }
                aria-pressed={mapMode === 'region'}
                className="eyebrow border border-white/15 px-2.5 py-1 text-neutral-400 transition-colors hover:border-white/40 hover:text-white"
              >
                {mapMode === 'morph' ? 'Full region' : 'Country morph'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
