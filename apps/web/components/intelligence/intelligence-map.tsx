'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createMonochromeStyle, loadMapModules } from '@islegrid/maps';
import type {
  EntertainmentIntelligenceResponse,
  IntelligenceViewId,
} from '@islegrid/sdk';
import type { IControl, Map as MapLibreMap } from 'maplibre-gl';
import type { MapboxOverlay } from '@deck.gl/mapbox';
import { buildCaribbeanBoundariesGeoJson } from '@/lib/workbench/datasets';

interface IntelligenceMapProps {
  data: EntertainmentIntelligenceResponse;
  activeView: IntelligenceViewId;
  selectedParish: string | null;
  onSelectParish: (parish: string | null) => void;
}

const JAMAICA_BOUNDS: [[number, number], [number, number]] = [
  [-78.5, 17.65],
  [-76.1, 18.6],
];

const GENRE_COLORS: readonly [number, number, number, number][] = [
  [255, 255, 255, 235],
  [56, 189, 248, 235],
  [163, 163, 163, 235],
  [245, 158, 11, 235],
];

function sequentialRamp(
  value: number,
  max: number,
  alpha = 175,
): [number, number, number, number] {
  const t = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  if (t <= 0) return [24, 24, 24, Math.round(alpha * 0.5)];
  if (t < 0.4) {
    const k = t / 0.4;
    return [
      Math.round(30 + k * 22),
      Math.round(41 + k * 50),
      Math.round(59 + k * 66),
      alpha,
    ];
  }
  const k = (t - 0.4) / 0.6;
  return [
    Math.round(52 + k * 4),
    Math.round(91 + k * 98),
    Math.round(125 + k * 123),
    alpha,
  ];
}

const VIEW_LEGENDS: Record<
  IntelligenceViewId,
  { title: string; unit: string; low: string; high: string; note: string }
> = {
  density: {
    title: 'Parish & H3 Venue Density',
    unit: 'venues / 100 km² · H3 res 8',
    low: 'Low',
    high: 'High',
    note: 'Click any parish to synchronize charts & tables',
  },
  events: {
    title: 'Event Listings & DBSCAN Clusters',
    unit: 'verified listings (not attendance)',
    low: 'Fewer listings',
    high: 'More listings',
    note: 'DBSCAN eps=300 m, min_samples=3 (EPSG:3448)',
  },
  seasonality: {
    title: 'Filtered Listing Distribution',
    unit: 'listings in selected date window',
    low: 'Low',
    high: 'High',
    note: 'Updated server-side by date range & parish',
  },
  genre: {
    title: 'Venue Genre-Profile Clusters',
    unit: 'k-means k=4 clusters',
    low: 'Cluster 0–3',
    high: 'See chart',
    note: 'Venues colored by backend genre_cluster',
  },
  price: {
    title: 'Median Minimum Ticket Price',
    unit: 'listed currency (no conversion)',
    low: 'Lower median',
    high: 'Higher median',
    note: 'Aggregated per parish by backend pipeline',
  },
  accessibility: {
    title: 'Population-Weighted Mean Distance',
    unit: 'km to nearest venue (WorldPop 2020)',
    low: 'Closer',
    high: 'Farther',
    note: 'Straight-line distance in EPSG:3448',
  },
  saturation: {
    title: 'Daily H3 Listing Saturation',
    unit: 'peak listings / day / H3 cell',
    low: '1 listing/day',
    high: 'Peak cell',
    note: '±3 h overlap within 2 km competition window',
  },
};

export function IntelligenceMap({
  data,
  activeView,
  selectedParish,
  onSelectParish,
}: IntelligenceMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const modsRef = useRef<Awaited<ReturnType<typeof loadMapModules>> | null>(
    null,
  );
  const onSelectParishRef = useRef(onSelectParish);
  const selectedParishRef = useRef(selectedParish);

  useEffect(() => {
    onSelectParishRef.current = onSelectParish;
    selectedParishRef.current = selectedParish;
  });

  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);
  const [zoom, setZoom] = useState(8.0);

  const basemapBoundaries = useMemo(
    () => buildCaribbeanBoundariesGeoJson(),
    [],
  );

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
          style: createMonochromeStyle(basemapBoundaries),
          center: [-77.3, 18.12],
          zoom: 8.0,
          minZoom: 6,
          maxZoom: 14,
          attributionControl: false,
        });

        overlay = new mods.overlay.MapboxOverlay({
          interleaved: false,
          layers: [],
        });

        map.on('load', () => {
          if (cancelled || !map || !overlay) return;
          map.addControl(overlay as unknown as IControl);
          map.fitBounds(JAMAICA_BOUNDS, { padding: 36, duration: 0 });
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
              : 'Unable to initialize WebGL map.',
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

  // Compute max values from pre-computed backend feature properties for color scaling.
  const maxes = useMemo(() => {
    const parishFeatures =
      (
        data.layers.parishes as {
          features?: Array<{ properties?: Record<string, unknown> }>;
        }
      ).features ?? [];
    const h3Features =
      (
        data.layers.h3_cells as {
          features?: Array<{ properties?: Record<string, unknown> }>;
        }
      ).features ?? [];
    const maxOf = (
      arr: Array<{ properties?: Record<string, unknown> }>,
      key: string,
    ) => Math.max(1, ...arr.map((f) => Number(f.properties?.[key] ?? 0) || 0));
    return {
      density: maxOf(parishFeatures, 'venues_per_100km2'),
      listings: maxOf(parishFeatures, 'filtered_listings'),
      price: maxOf(parishFeatures, 'median_price_min'),
      distance: maxOf(parishFeatures, 'population_weighted_mean_distance_km'),
      h3Density: maxOf(h3Features, 'venues_per_km2'),
      h3Sat: maxOf(h3Features, 'peak_day_listings'),
    };
  }, [data]);

  // Update deck.gl layers directly from backend GeoJSON outputs.
  useEffect(() => {
    const overlay = overlayRef.current;
    const mods = modsRef.current;
    if (!ready || !overlay || !mods) return;

    const { GeoJsonLayer } = mods.layers;
    const deckLayers = [];

    // 1. Parish choropleth layer (always interactive for region selection)
    deckLayers.push(
      new GeoJsonLayer({
        id: 'intelligence-parishes',
        data: data.layers.parishes as unknown as GeoJSON.FeatureCollection,
        pickable: true,
        stroked: true,
        filled: true,
        lineWidthMinPixels: 1,
        getLineWidth: (f) => {
          const name = String(
            (f.properties as Record<string, unknown> | null)?.name ?? '',
          );
          return selectedParish === name ? 2.5 : 1;
        },
        getLineColor: (f) => {
          const name = String(
            (f.properties as Record<string, unknown> | null)?.name ?? '',
          );
          return selectedParish === name
            ? [255, 255, 255, 255]
            : [255, 255, 255, 75];
        },
        getFillColor: (f) => {
          const props = (f.properties as Record<string, unknown> | null) ?? {};
          const name = String(props.name ?? '');
          const dimmed = selectedParish !== null && selectedParish !== name;
          const alpha = dimmed ? 48 : 165;

          if (activeView === 'density') {
            return sequentialRamp(
              Number(props.venues_per_100km2 ?? 0),
              maxes.density,
              alpha,
            );
          }
          if (activeView === 'seasonality' || activeView === 'events') {
            return sequentialRamp(
              Number(props.filtered_listings ?? 0),
              maxes.listings,
              alpha,
            );
          }
          if (activeView === 'price') {
            return sequentialRamp(
              Number(props.median_price_min ?? 0),
              maxes.price,
              alpha,
            );
          }
          if (activeView === 'accessibility') {
            return sequentialRamp(
              Number(props.population_weighted_mean_distance_km ?? 0),
              maxes.distance,
              alpha,
            );
          }
          return [26, 26, 26, dimmed ? 45 : 110];
        },
        onHover: (info) => {
          const props = info.object?.properties as
            Record<string, unknown> | undefined;
          if (!props?.name) {
            setHoverInfo(null);
            return;
          }
          const name = String(props.name);
          const venues = Number(props.venues ?? 0);
          const listings = Number(props.filtered_listings ?? 0);
          setHoverInfo(`${name} · ${venues} venues · ${listings} listings`);
        },
        onClick: (info) => {
          const props = info.object?.properties as
            Record<string, unknown> | undefined;
          const name = props?.name ? String(props.name) : null;
          if (!name) return;
          onSelectParishRef.current(
            selectedParishRef.current === name ? null : name,
          );
        },
        updateTriggers: {
          getFillColor: [activeView, selectedParish, maxes],
          getLineColor: [selectedParish],
          getLineWidth: [selectedParish],
        },
      }),
    );

    // 2. Backend H3 cells (shown in Density and Saturation views)
    if (activeView === 'density' || activeView === 'saturation') {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'intelligence-h3-cells',
          data: data.layers.h3_cells as unknown as GeoJSON.FeatureCollection,
          pickable: true,
          stroked: true,
          filled: true,
          lineWidthMinPixels: 1,
          getLineColor: [255, 255, 255, 110],
          getFillColor: (f) => {
            const props =
              (f.properties as Record<string, unknown> | null) ?? {};
            if (activeView === 'saturation') {
              return sequentialRamp(
                Number(props.peak_day_listings ?? 0),
                maxes.h3Sat,
                210,
              );
            }
            return sequentialRamp(
              Number(props.venues_per_km2 ?? 0),
              maxes.h3Density,
              200,
            );
          },
          onHover: (info) => {
            const props = info.object?.properties as
              Record<string, unknown> | undefined;
            if (!props?.h3_cell) return;
            setHoverInfo(
              `H3 ${String(props.h3_cell).slice(0, 9)} · ${props.venues ?? 0} venues · peak ${props.peak_day_listings ?? 0}/day`,
            );
          },
          updateTriggers: {
            getFillColor: [activeView, maxes],
          },
        }),
      );
    }

    // 3. Backend DBSCAN cluster hulls (shown in Event Geography view)
    if (activeView === 'events') {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'intelligence-dbscan',
          data: data.layers
            .dbscan_clusters as unknown as GeoJSON.FeatureCollection,
          pickable: true,
          stroked: true,
          filled: true,
          lineWidthMinPixels: 1.5,
          getFillColor: [56, 189, 248, 70],
          getLineColor: [56, 189, 248, 220],
          onHover: (info) => {
            const props = info.object?.properties as
              Record<string, unknown> | undefined;
            if (props?.cluster === undefined) return;
            setHoverInfo(
              `DBSCAN Cluster #${props.cluster} · ${props.venues} venues · ${props.event_listings} listings`,
            );
          },
        }),
      );
    }

    // 4. Backend venue points (shown in Event Geography, Genre, Accessibility)
    if (
      activeView === 'events' ||
      activeView === 'genre' ||
      activeView === 'accessibility'
    ) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'intelligence-venues',
          data: data.layers.venues as unknown as GeoJSON.FeatureCollection,
          pickable: true,
          pointType: 'circle',
          pointRadiusUnits: 'pixels',
          stroked: true,
          filled: true,
          lineWidthMinPixels: 1,
          getPointRadius: (f) => {
            const listings = Number(
              (f.properties as Record<string, unknown> | null)
                ?.event_listings ?? 1,
            );
            return Math.min(11, Math.max(4, 3 + Math.sqrt(listings) * 1.4));
          },
          getFillColor: (f) => {
            const props =
              (f.properties as Record<string, unknown> | null) ?? {};
            if (activeView === 'genre') {
              const gc = Number(props.genre_cluster ?? 0);
              return (
                GENRE_COLORS[Math.abs(gc) % GENRE_COLORS.length] ?? [
                  255, 255, 255, 220,
                ]
              );
            }
            return [255, 255, 255, 230];
          },
          getLineColor: [0, 0, 0, 220],
          onHover: (info) => {
            const props = info.object?.properties as
              Record<string, unknown> | undefined;
            if (!props?.name) return;
            setHoverInfo(
              `${props.name} (${props.parish}) · ${props.event_listings} listings · ${props.nearest_road_m} m to road`,
            );
          },
          updateTriggers: {
            getFillColor: [activeView],
          },
        }),
      );
    }

    overlay.setProps({ layers: deckLayers });
  }, [ready, data, activeView, selectedParish, maxes]);

  const legend = VIEW_LEGENDS[activeView];

  const handleReset = () => {
    mapRef.current?.fitBounds(JAMAICA_BOUNDS, { padding: 36, duration: 450 });
  };

  return (
    <div className="relative h-[400px] w-full overflow-hidden border border-white/15 bg-[#050505] sm:h-[460px]">
      <div
        ref={hostRef}
        className="h-full w-full"
        aria-label="Synchronized Jamaica Entertainment Intelligence Map"
      />

      {!ready && !mapError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#050505]">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-neutral-500">
            Loading backend spatial layers…
          </p>
        </div>
      )}

      {mapError && (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center bg-[#050505] p-6 text-xs text-neutral-400"
        >
          {mapError}
        </div>
      )}

      {/* Zoom controls */}
      <div
        role="group"
        aria-label="Map zoom controls"
        className="absolute right-3 top-3 z-10 flex flex-col border border-white/20 bg-black/90"
      >
        <button
          type="button"
          onClick={() =>
            mapRef.current?.easeTo({
              zoom: (mapRef.current?.getZoom() ?? 8) + 1,
              duration: 220,
            })
          }
          aria-label="Zoom in"
          className="flex h-8 w-8 items-center justify-center font-mono text-sm text-white hover:bg-white hover:text-black"
        >
          +
        </button>
        <button
          type="button"
          onClick={() =>
            mapRef.current?.easeTo({
              zoom: (mapRef.current?.getZoom() ?? 8) - 1,
              duration: 220,
            })
          }
          aria-label="Zoom out"
          className="flex h-8 w-8 items-center justify-center border-t border-white/20 font-mono text-sm text-white hover:bg-white hover:text-black"
        >
          −
        </button>
        <button
          type="button"
          onClick={handleReset}
          aria-label="Reset map extent"
          className="flex h-8 w-8 items-center justify-center border-t border-white/20 font-mono text-[10px] uppercase text-neutral-300 hover:bg-white hover:text-black"
        >
          Fit
        </button>
      </div>

      {/* Hover readout */}
      {hoverInfo && (
        <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-[calc(100%-4rem)] border border-white/25 bg-black/90 px-3 py-1.5 font-mono text-[11px] text-white">
          {hoverInfo}
        </div>
      )}

      {/* Dynamic Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[min(24rem,calc(100%-1.5rem))] border border-white/20 bg-black/90 p-3 text-white">
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-white">
            {legend.title}
          </p>
          <span className="border border-white/25 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-neutral-300">
            {data.data_kind}
          </span>
        </div>
        <p className="mt-1 font-mono text-[10px] text-neutral-400">
          {legend.unit} · Zoom {zoom}
        </p>
        {activeView === 'genre' ? (
          <div className="mt-2 flex flex-wrap gap-3 font-mono text-[10px] text-neutral-300">
            {['C0', 'C1', 'C2', 'C3'].map((c, idx) => {
              const col = GENRE_COLORS[idx]!;
              return (
                <span key={c} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: `rgb(${col[0]}, ${col[1]}, ${col[2]})`,
                    }}
                  />
                  {c}
                </span>
              );
            })}
          </div>
        ) : (
          <div className="mt-2 flex items-center gap-2 font-mono text-[10px] text-neutral-400">
            <span>{legend.low}</span>
            <span
              aria-hidden="true"
              className="h-1.5 flex-1"
              style={{
                background:
                  'linear-gradient(90deg, #1e293b 0%, #0369a1 55%, #38bdf8 100%)',
              }}
            />
            <span>{legend.high}</span>
          </div>
        )}
        <p className="mt-1.5 text-[10px] text-neutral-500">{legend.note}</p>
      </div>
    </div>
  );
}
