'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createMonochromeStyle, loadMapModules } from '@islegrid/maps';
import type { SimulationRunResponse } from '@islegrid/sdk';
import type { IControl, Map as MapLibreMap } from 'maplibre-gl';
import type { Layer } from '@deck.gl/core';
import type { MapboxOverlay } from '@deck.gl/mapbox';
import type { FeatureCollection } from 'geojson';
import { SyntheticBanner } from './synthetic-banner';

interface SimulationMapProps {
  run: SimulationRunResponse;
  selectedBin: number;
}

interface GeoFeature {
  type: 'Feature';
  geometry: {
    type: string;
    coordinates: unknown;
  };
  properties: Record<string, unknown>;
}

interface GeoCollection {
  type: 'FeatureCollection';
  features: GeoFeature[];
}

function asCollection(raw: Record<string, unknown> | undefined): GeoCollection {
  if (raw && Array.isArray(raw.features)) {
    return {
      type: 'FeatureCollection',
      features: raw.features as GeoFeature[],
    };
  }
  return { type: 'FeatureCollection', features: [] };
}

function collectCoords(coords: unknown, out: [number, number][]) {
  if (!Array.isArray(coords)) return;
  if (
    coords.length >= 2 &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number'
  ) {
    out.push([coords[0], coords[1]]);
    return;
  }
  for (const item of coords) {
    collectCoords(item, out);
  }
}

function computeBounds(
  collections: GeoCollection[],
  originLon: number,
  originLat: number,
): [[number, number], [number, number]] {
  const pts: [number, number][] = [];
  for (const fc of collections) {
    for (const f of fc.features) {
      if (f.geometry) collectCoords(f.geometry.coordinates, pts);
    }
  }
  if (pts.length === 0) {
    return [
      [originLon - 0.005, originLat - 0.005],
      [originLon + 0.005, originLat + 0.005],
    ];
  }
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of pts) {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  }
  const padLon = Math.max((maxLon - minLon) * 0.12, 0.0008);
  const padLat = Math.max((maxLat - minLat) * 0.12, 0.0008);
  return [
    [minLon - padLon, minLat - padLat],
    [maxLon + padLon, maxLat + padLat],
  ];
}

function densityColor(
  value: number,
  max: number,
): [number, number, number, number] {
  if (value <= 0 || max <= 0) return [24, 24, 24, 70];
  const t = Math.max(0, Math.min(1, value / max));
  if (t < 0.45) {
    const k = t / 0.45;
    return [
      Math.round(30 + k * 24),
      Math.round(45 + k * 58),
      Math.round(68 + k * 74),
      Math.round(110 + k * 65),
    ];
  }
  const k = (t - 0.45) / 0.55;
  return [
    Math.round(54 + k * 2),
    Math.round(103 + k * 86),
    Math.round(142 + k * 106),
    Math.round(175 + k * 45),
  ];
}

function flowColor(
  value: number,
  max: number,
): [number, number, number, number] {
  if (value <= 0 || max <= 0) return [90, 90, 90, 95];
  const t = Math.max(0, Math.min(1, value / max));
  const v = Math.round(145 + t * 110);
  return [v, v, v, Math.round(150 + t * 105)];
}

export function SimulationMap({ run, selectedBin }: SimulationMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const modsRef = useRef<Awaited<ReturnType<typeof loadMapModules>> | null>(
    null,
  );

  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);
  const [zoom, setZoom] = useState(14.5);

  const [showDensity, setShowDensity] = useState(true);
  const [showFlows, setShowFlows] = useState(true);
  const [showGates, setShowGates] = useState(true);
  const [showBands, setShowBands] = useState(true);

  const pathFlows = useMemo(
    () => asCollection(run.layers.path_flows),
    [run.layers.path_flows],
  );
  const densityH3 = useMemo(
    () => asCollection(run.layers.density_h3),
    [run.layers.density_h3],
  );
  const gates = useMemo(
    () => asCollection(run.layers.gates),
    [run.layers.gates],
  );
  const routeProgression = useMemo(
    () => asCollection(run.layers.route_progression),
    [run.layers.route_progression],
  );

  const siteBounds = useMemo(
    () =>
      computeBounds(
        [pathFlows, densityH3, gates, routeProgression],
        run.summary.scenario.origin_lon,
        run.summary.scenario.origin_lat,
      ),
    [
      pathFlows,
      densityH3,
      gates,
      routeProgression,
      run.summary.scenario.origin_lon,
      run.summary.scenario.origin_lat,
    ],
  );

  const siteCenter = useMemo<[number, number]>(
    () => [
      (siteBounds[0][0] + siteBounds[1][0]) / 2,
      (siteBounds[0][1] + siteBounds[1][1]) / 2,
    ],
    [siteBounds],
  );

  const maxes = useMemo(() => {
    let maxFlow = 1;
    for (const f of pathFlows.features) {
      const arr = f.properties.traversals_by_bin;
      if (Array.isArray(arr)) {
        for (const v of arr) {
          if (typeof v === 'number' && v > maxFlow) maxFlow = v;
        }
      }
    }
    let maxDensity = 1;
    for (const f of densityH3.features) {
      const arr = f.properties.person_minutes_by_bin;
      if (Array.isArray(arr)) {
        for (const v of arr) {
          if (typeof v === 'number' && v > maxDensity) maxDensity = v;
        }
      }
    }
    let maxGateQueue = 1;
    for (const f of gates.features) {
      const q = Number(f.properties.queue_max ?? 0);
      if (q > maxGateQueue) maxGateQueue = q;
    }
    return { maxFlow, maxDensity, maxGateQueue };
  }, [pathFlows, densityH3, gates]);

  // Initialize MapLibre GL JS + deck.gl overlay once on the client.
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;
    let overlay: MapboxOverlay | null = null;

    async function init() {
      try {
        const mods = await loadMapModules();
        if (cancelled || !container) return;
        modsRef.current = mods;
        mods.maplibre.setWorkerUrl('/maplibre-worker.js');

        map = new mods.maplibre.Map({
          container,
          style: createMonochromeStyle({
            type: 'FeatureCollection',
            features: [],
          }),
          center: siteCenter,
          zoom: 14.5,
          minZoom: 10,
          maxZoom: 19,
          attributionControl: false,
        });

        overlay = new mods.overlay.MapboxOverlay({
          interleaved: false,
          layers: [],
        });

        map.on('load', () => {
          if (cancelled || !map || !overlay) return;
          map.addControl(overlay as unknown as IControl);
          map.fitBounds(siteBounds, { padding: 48, duration: 0 });
          setZoom(Number(map.getZoom().toFixed(1)));
          mapRef.current = map;
          overlayRef.current = overlay;
          setReady(true);
        });

        map.on('zoomend', () => {
          if (map) setZoom(Number(map.getZoom().toFixed(1)));
        });
      } catch (err) {
        if (!cancelled) {
          setMapError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize WebGL simulation map.',
          );
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
      if (overlay && map) {
        try {
          map.removeControl(overlay as unknown as IControl);
        } catch {
          // Ignore teardown error.
        }
      }
      overlay?.finalize();
      map?.remove();
      mapRef.current = null;
      overlayRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fit bounds if the loaded run changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.fitBounds(siteBounds, { padding: 48, duration: 250 });
  }, [ready, siteBounds]);

  // Update deck.gl layers whenever selectedBin, run, or layer toggles change.
  useEffect(() => {
    const overlay = overlayRef.current;
    const mods = modsRef.current;
    if (!ready || !overlay || !mods) return;

    const { GeoJsonLayer } = mods.layers;
    const activeSeries = run.timeseries.series[selectedBin];
    const deckLayers: Layer[] = [];

    if (showDensity && densityH3.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'sim-density-h3',
          data: densityH3 as unknown as FeatureCollection,
          pickable: true,
          filled: true,
          stroked: true,
          lineWidthMinPixels: 1,
          getLineColor: [255, 255, 255, 40],
          getFillColor: (d: unknown) => {
            const props = (d as GeoFeature).properties;
            const arr = props.person_minutes_by_bin;
            const val =
              Array.isArray(arr) && typeof arr[selectedBin] === 'number'
                ? (arr[selectedBin] as number)
                : 0;
            return densityColor(val, maxes.maxDensity);
          },
          updateTriggers: {
            getFillColor: [selectedBin, maxes.maxDensity],
          },
          onHover: (info: { object?: unknown }) => {
            const obj = info.object as GeoFeature | undefined;
            if (!obj) {
              setHoverInfo(null);
              return;
            }
            const arr = obj.properties.person_minutes_by_bin;
            const val =
              Array.isArray(arr) && typeof arr[selectedBin] === 'number'
                ? (arr[selectedBin] as number)
                : 0;
            setHoverInfo(
              `H3 ${String(obj.properties.h3_cell ?? '')} · ${val.toFixed(1)} simulated person-min (bin ${selectedBin}) · SYNTHETIC`,
            );
          },
        }),
      );
    }

    if (showFlows && pathFlows.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'sim-path-flows',
          data: pathFlows as unknown as FeatureCollection,
          pickable: true,
          stroked: true,
          filled: false,
          lineWidthUnits: 'pixels',
          lineWidthMinPixels: 1.5,
          lineWidthMaxPixels: 14,
          getLineWidth: (d: unknown) => {
            const arr = (d as GeoFeature).properties.traversals_by_bin;
            const val =
              Array.isArray(arr) && typeof arr[selectedBin] === 'number'
                ? (arr[selectedBin] as number)
                : 0;
            return 1.5 + (val / maxes.maxFlow) * 11;
          },
          getLineColor: (d: unknown) => {
            const arr = (d as GeoFeature).properties.traversals_by_bin;
            const val =
              Array.isArray(arr) && typeof arr[selectedBin] === 'number'
                ? (arr[selectedBin] as number)
                : 0;
            return flowColor(val, maxes.maxFlow);
          },
          updateTriggers: {
            getLineWidth: [selectedBin, maxes.maxFlow],
            getLineColor: [selectedBin, maxes.maxFlow],
          },
          onHover: (info: { object?: unknown }) => {
            const obj = info.object as GeoFeature | undefined;
            if (!obj) {
              setHoverInfo(null);
              return;
            }
            const arr = obj.properties.traversals_by_bin;
            const val =
              Array.isArray(arr) && typeof arr[selectedBin] === 'number'
                ? (arr[selectedBin] as number)
                : 0;
            const total = Number(obj.properties.traversals_total ?? 0);
            setHoverInfo(
              `Path segment · ${val.toLocaleString()} simulated traversals in bin ${selectedBin} (${total.toLocaleString()} total) · SYNTHETIC`,
            );
          },
        }),
      );
    }

    if (showBands && routeProgression.features.length > 0) {
      const activeBands: GeoCollection = {
        type: 'FeatureCollection',
        features: routeProgression.features.filter(
          (f) => Number(f.properties.bin) === selectedBin,
        ),
      };

      deckLayers.push(
        new GeoJsonLayer({
          id: 'sim-route-bands',
          data: activeBands as unknown as FeatureCollection,
          pickable: true,
          stroked: true,
          filled: true,
          pointRadiusUnits: 'pixels',
          getPointRadius: 9,
          lineWidthUnits: 'pixels',
          getLineWidth: 6,
          getLineColor: (d: unknown) => {
            const band = String((d as GeoFeature).properties.band ?? '');
            return band === 'band-1'
              ? [245, 158, 11, 245]
              : [255, 255, 255, 245];
          },
          getFillColor: (d: unknown) => {
            const band = String((d as GeoFeature).properties.band ?? '');
            return band === 'band-1'
              ? [245, 158, 11, 245]
              : [255, 255, 255, 245];
          },
          updateTriggers: {
            data: [selectedBin],
          },
          onHover: (info: { object?: unknown }) => {
            const obj = info.object as GeoFeature | undefined;
            if (!obj) {
              setHoverInfo(null);
              return;
            }
            const band = String(obj.properties.band ?? 'band');
            const pct = Number(obj.properties.progress_pct ?? 0);
            const status = String(obj.properties.status ?? '');
            setHoverInfo(
              `Parade ${band} · ${pct.toFixed(1)}% route progress (${status}) · SYNTHETIC`,
            );
          },
        }),
      );
    }

    if (showGates && gates.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'sim-gates',
          data: gates as unknown as FeatureCollection,
          pickable: true,
          filled: true,
          stroked: true,
          pointRadiusUnits: 'pixels',
          lineWidthUnits: 'pixels',
          getLineWidth: 2,
          getLineColor: [0, 0, 0, 255],
          getFillColor: (d: unknown) => {
            const gateId = String((d as GeoFeature).properties.gate ?? '');
            const queueVal = Number(activeSeries?.[`${gateId}_queue_max`] ?? 0);
            return queueVal > 0 ? [245, 158, 11, 245] : [255, 255, 255, 235];
          },
          getPointRadius: (d: unknown) => {
            const gateId = String((d as GeoFeature).properties.gate ?? '');
            const queueVal = Number(activeSeries?.[`${gateId}_queue_max`] ?? 0);
            return 7 + Math.min(14, (queueVal / maxes.maxGateQueue) * 14);
          },
          updateTriggers: {
            getFillColor: [selectedBin],
            getPointRadius: [selectedBin, maxes.maxGateQueue],
          },
          onHover: (info: { object?: unknown }) => {
            const obj = info.object as GeoFeature | undefined;
            if (!obj) {
              setHoverInfo(null);
              return;
            }
            const gateId = String(obj.properties.gate ?? 'gate');
            const qMax = Number(activeSeries?.[`${gateId}_queue_max`] ?? 0);
            const waitMin = Number(
              activeSeries?.[`${gateId}_mean_wait_min`] ?? 0,
            );
            const entries = Number(activeSeries?.[`${gateId}_entries`] ?? 0);
            setHoverInfo(
              `Gate ${gateId} · simulated max queue ${qMax.toFixed(0)} · mean wait ${waitMin.toFixed(1)} min · ${entries} simulated entries (bin ${selectedBin}) · SYNTHETIC`,
            );
          },
        }),
      );
    }

    overlay.setProps({ layers: deckLayers });
  }, [
    ready,
    run.timeseries.series,
    selectedBin,
    densityH3,
    pathFlows,
    gates,
    routeProgression,
    showDensity,
    showFlows,
    showGates,
    showBands,
    maxes,
  ]);

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 200 });
  };

  const handleFitBounds = () => {
    const map = mapRef.current;
    if (!map) return;
    map.fitBounds(siteBounds, { padding: 48, duration: 250 });
  };

  return (
    <section
      aria-label="Synthetic mobility spatial map"
      className="border border-white/12 bg-black"
    >
      <SyntheticBanner variant="card" />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div>
          <h2 className="text-sm font-medium tracking-[-0.01em] text-white">
            Invented Demo Site Spatial State
          </h2>
          <p className="mt-0.5 font-mono text-[11px] text-neutral-500">
            Origin {run.summary.scenario.origin_lat.toFixed(3)}°N,{' '}
            {run.summary.scenario.origin_lon.toFixed(3)}°E (invented coordinates
            — not Jamaica) · H3 res {run.summary.scenario.h3_resolution}
          </p>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Toggle map layers"
        >
          {[
            {
              label: 'H3 density',
              active: showDensity,
              toggle: () => setShowDensity((v) => !v),
            },
            {
              label: 'Path flows',
              active: showFlows,
              toggle: () => setShowFlows((v) => !v),
            },
            {
              label: 'Gates',
              active: showGates,
              toggle: () => setShowGates((v) => !v),
            },
            {
              label: 'Parade bands',
              active: showBands,
              toggle: () => setShowBands((v) => !v),
            },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              aria-pressed={item.active}
              onClick={item.toggle}
              className={`border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                item.active
                  ? 'border-white/40 bg-white text-black'
                  : 'border-white/15 bg-black text-neutral-400 hover:border-white/30 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative h-[440px] w-full bg-[#060606] sm:h-[520px]">
        <div
          ref={hostRef}
          className="h-full w-full"
          aria-label="Interactive synthetic site map"
        />

        {mapError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/90 p-6 text-center">
            <div className="max-w-md border border-white/15 bg-black p-5">
              <p className="text-sm font-medium text-white">
                WebGL map unavailable
              </p>
              <p className="mt-2 text-xs text-neutral-400">{mapError}</p>
            </div>
          </div>
        )}

        {/* Map Controls */}
        <div className="pointer-events-auto absolute right-3 top-3 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => handleZoom(0.8)}
            aria-label="Zoom in"
            className="flex h-8 w-8 items-center justify-center border border-white/20 bg-black/85 font-mono text-sm text-white backdrop-blur hover:border-white/50"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-0.8)}
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center border border-white/20 bg-black/85 font-mono text-sm text-white backdrop-blur hover:border-white/50"
          >
            −
          </button>
          <button
            type="button"
            onClick={handleFitBounds}
            aria-label="Fit to invented site bounds"
            className="flex h-8 w-8 items-center justify-center border border-white/20 bg-black/85 font-mono text-[10px] text-white backdrop-blur hover:border-white/50"
            title="Fit to site bounds"
          >
            FIT
          </button>
        </div>

        {/* Hover Readout */}
        {hoverInfo && (
          <div className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-4rem)] border border-white/25 bg-black/90 px-3 py-1.5 font-mono text-[11px] text-white backdrop-blur">
            {hoverInfo}
          </div>
        )}

        {/* Legend */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2">
          <div className="border border-white/15 bg-black/85 px-3 py-2 backdrop-blur">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
              Bin {selectedBin} Legend · Simulated Layers
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-300">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-5 bg-gradient-to-r from-[#1e2d44] to-[#38bdf8]" />
                H3 person-min
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-1 w-5 bg-white" />
                Path traversals (width)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-400" />
                Gate queue / Band 1
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-white" />
                Band 2
              </span>
            </div>
          </div>
          <span className="border border-white/15 bg-black/85 px-2.5 py-1 font-mono text-[10px] text-neutral-400 backdrop-blur">
            z{zoom.toFixed(1)}
          </span>
        </div>
      </div>
    </section>
  );
}
