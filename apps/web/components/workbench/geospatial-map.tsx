'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildHexGrid,
  buildPointClusters,
  createMonochromeStyle,
  loadMapModules,
  type Bounds,
  type HexCellFeature,
  type PointCluster,
  type SpatialPointFeature,
} from '@islegrid/maps';
import type { IControl, Map as MapLibreMap } from 'maplibre-gl';
import type { MapboxOverlay } from '@deck.gl/mapbox';

export interface MapLayerToggles {
  clusters: boolean;
  heatmap: boolean;
  hex: boolean;
  choropleth: boolean;
  boundaries: boolean;
}

export type MapPopupPayload =
  | {
      kind: 'point';
      feature: SpatialPointFeature;
    }
  | {
      kind: 'hex';
      cell: HexCellFeature['properties'];
      dataKind: string;
    }
  | {
      kind: 'region';
      name: string;
      iso: string;
      group: string;
      metric: number;
      unit: string;
      dataKind: string;
    };

interface GeospatialMapProps {
  boundariesGeoJson: GeoJSON.FeatureCollection;
  choroplethGeoJson: GeoJSON.FeatureCollection;
  points: readonly SpatialPointFeature[];
  layers: MapLayerToggles;
  fitBounds: Bounds;
  selectedFeature: SpatialPointFeature | null;
  dataKind: 'observed' | 'estimated' | 'synthetic';
  onSelectFeature: (feature: SpatialPointFeature | null) => void;
  onViewportBoundsChange: (bounds: Bounds) => void;
}

const HEATMAP_SOURCE_ID = 'workbench-heatmap-points';
const HEATMAP_LAYER_ID = 'workbench-heatmap-layer';

/** Restrained analytical color ramp (grayscale -> muted slate -> cyan). */
function analyticalRamp(
  t: number,
  alpha = 185,
): [number, number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0) return [32, 32, 32, Math.round(alpha * 0.45)];
  if (clamped < 0.35) {
    const k = clamped / 0.35;
    return [
      Math.round(38 + k * 24),
      Math.round(48 + k * 42),
      Math.round(62 + k * 60),
      alpha,
    ];
  }
  const k = (clamped - 0.35) / 0.65;
  return [
    Math.round(62 - k * 6),
    Math.round(90 + k * 99),
    Math.round(122 + k * 126),
    alpha,
  ];
}

export function GeospatialMap({
  boundariesGeoJson,
  choroplethGeoJson,
  points,
  layers,
  fitBounds,
  selectedFeature,
  dataKind,
  onSelectFeature,
  onViewportBoundsChange,
}: GeospatialMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const deckModulesRef = useRef<Awaited<
    ReturnType<typeof loadMapModules>
  > | null>(null);
  const boundsCallbackRef = useRef(onViewportBoundsChange);
  const selectFeatureRef = useRef(onSelectFeature);

  useEffect(() => {
    boundsCallbackRef.current = onViewportBoundsChange;
    selectFeatureRef.current = onSelectFeature;
  });

  const [ready, setReady] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(7.4);
  const [popup, setPopup] = useState<MapPopupPayload | null>(null);

  const clusters = useMemo(
    () => buildPointClusters(points, zoom),
    [points, zoom],
  );

  const hexGrid = useMemo(() => {
    const radiusKm = zoom >= 9 ? 6 : zoom >= 7 ? 12 : 28;
    return buildHexGrid(points, radiusKm);
  }, [points, zoom]);

  const heatmapGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: points.map((p) => ({
        type: 'Feature',
        properties: { value: p.value },
        geometry: {
          type: 'Point',
          coordinates: [p.coordinates[0], p.coordinates[1]],
        },
      })),
    }),
    [points],
  );

  // Sync popup when a feature is selected from outside (e.g. Attribute Table).
  const activePopup: MapPopupPayload | null =
    popup ??
    (selectedFeature ? { kind: 'point', feature: selectedFeature } : null);

  // Initialize MapLibre GL JS + deck.gl overlay on the client only.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;
    let overlay: MapboxOverlay | null = null;

    async function init() {
      try {
        const mods = await loadMapModules();
        if (cancelled || !container) return;
        deckModulesRef.current = mods;
        mods.maplibre.setWorkerUrl('/maplibre-worker.js');

        const style = createMonochromeStyle(boundariesGeoJson);
        map = new mods.maplibre.Map({
          container,
          style,
          center: [
            (fitBounds[0] + fitBounds[2]) / 2,
            (fitBounds[1] + fitBounds[3]) / 2,
          ],
          zoom: 7.4,
          minZoom: 3,
          maxZoom: 15,
          attributionControl: false,
        });

        overlay = new mods.overlay.MapboxOverlay({
          interleaved: false,
          layers: [],
        });

        map.on('load', () => {
          if (cancelled || !map || !overlay) return;
          map.addControl(overlay as unknown as IControl);

          map.addSource(HEATMAP_SOURCE_ID, {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          map.addLayer({
            id: HEATMAP_LAYER_ID,
            type: 'heatmap',
            source: HEATMAP_SOURCE_ID,
            layout: { visibility: 'none' },
            paint: {
              'heatmap-weight': [
                'interpolate',
                ['linear'],
                ['get', 'value'],
                0,
                0.2,
                100,
                1,
              ],
              'heatmap-intensity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                3,
                0.8,
                11,
                2.2,
              ],
              'heatmap-color': [
                'interpolate',
                ['linear'],
                ['heatmap-density'],
                0,
                'rgba(0, 0, 0, 0)',
                0.25,
                'rgba(51, 65, 85, 0.55)',
                0.55,
                'rgba(2, 132, 199, 0.72)',
                0.8,
                'rgba(56, 189, 248, 0.85)',
                1,
                'rgba(248, 250, 252, 0.92)',
              ],
              'heatmap-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                3,
                16,
                10,
                34,
              ],
              'heatmap-opacity': 0.82,
            },
          });

          map.fitBounds(
            [
              [fitBounds[0], fitBounds[1]],
              [fitBounds[2], fitBounds[3]],
            ],
            { padding: 48, duration: 0, maxZoom: 9.5 },
          );

          const b = map.getBounds();
          boundsCallbackRef.current([
            b.getWest(),
            b.getSouth(),
            b.getEast(),
            b.getNorth(),
          ]);
          setZoom(Number(map.getZoom().toFixed(2)));
          mapRef.current = map;
          overlayRef.current = overlay;
          setReady(true);
        });

        map.on('moveend', () => {
          if (!map) return;
          const b = map.getBounds();
          boundsCallbackRef.current([
            b.getWest(),
            b.getSouth(),
            b.getEast(),
            b.getNorth(),
          ]);
          setZoom(Number(map.getZoom().toFixed(2)));
        });

        map.on('error', (e) => {
          if (e.error && /webgl/i.test(String(e.error.message ?? ''))) {
            setWebglError('WebGL rendering is unavailable in this browser.');
          }
        });
      } catch (err) {
        if (!cancelled) {
          setWebglError(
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
          // Map already tearing down.
        }
      }
      overlay?.finalize();
      map?.remove();
      mapRef.current = null;
      overlayRef.current = null;
      setReady(false);
    };
    // boundariesGeoJson is static licensed data; fitBounds changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fit bounds when country/dataset changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.fitBounds(
      [
        [fitBounds[0], fitBounds[1]],
        [fitBounds[2], fitBounds[3]],
      ],
      { padding: 48, duration: 650, maxZoom: 9.5 },
    );
  }, [ready, fitBounds]);

  // Fly to a feature selected from the Attribute Table.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !selectedFeature) return;
    map.flyTo({
      center: [selectedFeature.coordinates[0], selectedFeature.coordinates[1]],
      zoom: Math.max(map.getZoom(), 10.5),
      duration: 600,
    });
  }, [ready, selectedFeature]);

  // Sync MapLibre heatmap & boundary layer visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const source = map.getSource(HEATMAP_SOURCE_ID) as
      { setData?: (d: GeoJSON.FeatureCollection) => void } | undefined;
    source?.setData?.(heatmapGeoJson);

    if (map.getLayer(HEATMAP_LAYER_ID)) {
      map.setLayoutProperty(
        HEATMAP_LAYER_ID,
        'visibility',
        layers.heatmap ? 'visible' : 'none',
      );
    }
    if (map.getLayer('land-outline')) {
      map.setLayoutProperty(
        'land-outline',
        'visibility',
        layers.boundaries ? 'visible' : 'none',
      );
    }
  }, [ready, heatmapGeoJson, layers.heatmap, layers.boundaries]);

  // Sync deck.gl layers (choropleth, hex density, clusters, selected highlight).
  useEffect(() => {
    const overlay = overlayRef.current;
    const mods = deckModulesRef.current;
    if (!ready || !overlay || !mods) return;

    const { GeoJsonLayer, ScatterplotLayer, TextLayer } = mods.layers;
    const deckLayers = [];

    if (layers.choropleth) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'choropleth-layer',
          data: choroplethGeoJson,
          pickable: true,
          stroked: true,
          filled: true,
          lineWidthMinPixels: 1,
          getFillColor: (f) => {
            const props = f.properties as { normalized?: number } | null;
            return analyticalRamp(props?.normalized ?? 0, 170);
          },
          getLineColor: [255, 255, 255, 115],
          onClick: (info) => {
            const props = info.object?.properties as
              | {
                  name?: string;
                  iso?: string;
                  group?: string;
                  metric?: number;
                  unit?: string;
                  dataKind?: string;
                }
              | undefined;
            if (!props?.name) return;
            selectFeatureRef.current(null);
            setPopup({
              kind: 'region',
              name: props.name,
              iso: props.iso ?? '',
              group: props.group ?? '',
              metric: props.metric ?? 0,
              unit: props.unit ?? '',
              dataKind: props.dataKind ?? dataKind,
            });
          },
        }),
      );
    }

    if (layers.hex && hexGrid.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'hex-density-layer',
          data: hexGrid as unknown as GeoJSON.FeatureCollection,
          pickable: true,
          stroked: true,
          filled: true,
          lineWidthMinPixels: 1,
          getFillColor: (f) => {
            const props = f.properties as { normalized?: number } | null;
            return analyticalRamp(props?.normalized ?? 0, 150);
          },
          getLineColor: [255, 255, 255, 95],
          onClick: (info) => {
            const props = info.object?.properties as
              HexCellFeature['properties'] | undefined;
            if (!props) return;
            selectFeatureRef.current(null);
            setPopup({ kind: 'hex', cell: props, dataKind });
          },
        }),
      );
    }

    if (layers.clusters && clusters.length > 0) {
      deckLayers.push(
        new ScatterplotLayer<PointCluster>({
          id: 'point-clusters-layer',
          data: clusters,
          pickable: true,
          stroked: true,
          filled: true,
          radiusUnits: 'pixels',
          lineWidthMinPixels: 1.2,
          getPosition: (d) => [d.coordinates[0], d.coordinates[1]],
          getRadius: (d) =>
            d.isCluster ? Math.min(24, 10 + Math.sqrt(d.count) * 3.4) : 5.5,
          getFillColor: (d) =>
            d.isCluster ? [12, 12, 12, 235] : [255, 255, 255, 230],
          getLineColor: (d) =>
            d.isCluster ? [56, 189, 248, 235] : [0, 0, 0, 220],
          onClick: (info) => {
            const item = info.object as PointCluster | undefined;
            if (!item) return;
            if (item.isCluster) {
              mapRef.current?.flyTo({
                center: [item.coordinates[0], item.coordinates[1]],
                zoom: Math.min(13, (mapRef.current?.getZoom() ?? 7) + 2),
                duration: 500,
              });
              return;
            }
            if (item.feature) {
              setPopup({ kind: 'point', feature: item.feature });
              selectFeatureRef.current(item.feature);
            }
          },
        }),
      );

      const clusterLabels = clusters.filter((c) => c.isCluster);
      if (clusterLabels.length > 0) {
        deckLayers.push(
          new TextLayer<PointCluster>({
            id: 'cluster-count-labels',
            data: clusterLabels,
            pickable: false,
            getPosition: (d) => [d.coordinates[0], d.coordinates[1]],
            getText: (d) => String(d.count),
            getSize: 11,
            getColor: [255, 255, 255, 255],
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontWeight: 600,
          }),
        );
      }
    }

    if (selectedFeature) {
      deckLayers.push(
        new ScatterplotLayer<SpatialPointFeature>({
          id: 'selected-feature-ring',
          data: [selectedFeature],
          pickable: false,
          stroked: true,
          filled: false,
          radiusUnits: 'pixels',
          lineWidthMinPixels: 2,
          getPosition: (d) => [d.coordinates[0], d.coordinates[1]],
          getRadius: 11,
          getLineColor: [56, 189, 248, 255],
        }),
      );
    }

    overlay.setProps({ layers: deckLayers });
  }, [
    ready,
    layers.choropleth,
    layers.hex,
    layers.clusters,
    choroplethGeoJson,
    hexGrid,
    clusters,
    selectedFeature,
    dataKind,
  ]);

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 240 });
  };

  const handleReset = () => {
    const map = mapRef.current;
    if (!map) return;
    map.fitBounds(
      [
        [fitBounds[0], fitBounds[1]],
        [fitBounds[2], fitBounds[3]],
      ],
      { padding: 48, duration: 500, maxZoom: 9.5 },
    );
  };

  return (
    <div className="relative h-full min-h-[420px] w-full overflow-hidden border border-white/15 bg-[#050505]">
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="Interactive MapLibre and deck.gl geospatial canvas"
      />

      {!ready && !webglError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#050505]">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-neutral-500">
            Initializing WebGL map…
          </p>
        </div>
      )}

      {webglError && (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center bg-[#050505] p-6 text-center"
        >
          <p className="eyebrow text-neutral-400">Map renderer unavailable</p>
          <p className="mt-2 max-w-md text-sm text-neutral-500">{webglError}</p>
        </div>
      )}

      {/* Minimalist Swiss zoom / pan controls */}
      <div
        role="group"
        aria-label="Map zoom controls"
        className="absolute right-3 top-3 z-10 flex flex-col border border-white/20 bg-black/90"
      >
        <button
          type="button"
          onClick={() => handleZoom(1)}
          aria-label="Zoom in"
          className="flex h-8 w-8 items-center justify-center font-mono text-sm text-white transition-colors hover:bg-white hover:text-black"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => handleZoom(-1)}
          aria-label="Zoom out"
          className="flex h-8 w-8 items-center justify-center border-t border-white/20 font-mono text-sm text-white transition-colors hover:bg-white hover:text-black"
        >
          −
        </button>
        <button
          type="button"
          onClick={handleReset}
          aria-label="Reset map view"
          className="flex h-8 w-8 items-center justify-center border-t border-white/20 font-mono text-[10px] uppercase text-neutral-300 transition-colors hover:bg-white hover:text-black"
        >
          Fit
        </button>
      </div>

      {/* Live status & legend bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 border border-white/15 bg-black/85 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
        <span>EPSG:4326</span>
        <span className="text-neutral-700">·</span>
        <span>Zoom {zoom.toFixed(1)}</span>
        <span className="text-neutral-700">·</span>
        <span>{points.length} features</span>
        {(layers.hex || layers.choropleth || layers.heatmap) && (
          <>
            <span className="text-neutral-700">·</span>
            <span className="flex items-center gap-1.5">
              <span>Low</span>
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-10"
                style={{
                  background:
                    'linear-gradient(90deg, #26303e 0%, #0284c7 55%, #38bdf8 100%)',
                }}
              />
              <span>High</span>
            </span>
          </>
        )}
      </div>

      {/* Feature / hex / region popup */}
      {activePopup && (
        <div
          role="dialog"
          aria-label="Selected feature details"
          className="absolute left-3 top-3 z-20 w-[min(21rem,calc(100%-4rem))] border border-white/25 bg-black/95 p-4 text-white backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="border border-white/25 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-neutral-300">
                {activePopup.kind === 'point'
                  ? activePopup.feature.dataKind
                  : activePopup.dataKind}
              </span>
              <h4 className="mt-2 text-sm font-medium leading-snug text-white">
                {activePopup.kind === 'point'
                  ? activePopup.feature.name
                  : activePopup.kind === 'hex'
                    ? `Hex Cell · ${activePopup.cell.count} records`
                    : activePopup.name}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => {
                setPopup(null);
                onSelectFeature(null);
              }}
              aria-label="Close popup"
              className="px-1.5 py-0.5 font-mono text-xs text-neutral-400 hover:text-white"
            >
              ×
            </button>
          </div>

          {activePopup.kind === 'point' && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-white/12 pt-3 font-mono text-[11px]">
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">ID</dt>
                <dd className="text-neutral-200">{activePopup.feature.id}</dd>
              </div>
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">
                  Category
                </dt>
                <dd className="text-neutral-200">
                  {activePopup.feature.category}
                </dd>
              </div>
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">
                  Region
                </dt>
                <dd className="text-neutral-300">
                  {activePopup.feature.region}
                </dd>
              </div>
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">Date</dt>
                <dd className="text-neutral-300">{activePopup.feature.date}</dd>
              </div>
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">Value</dt>
                <dd className="text-sky-300">
                  {activePopup.feature.value} {activePopup.feature.unit}
                </dd>
              </div>
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">
                  Lon, Lat
                </dt>
                <dd className="text-neutral-400">
                  {activePopup.feature.coordinates[0].toFixed(3)},{' '}
                  {activePopup.feature.coordinates[1].toFixed(3)}
                </dd>
              </div>
              {activePopup.feature.notes && (
                <div className="col-span-2 border-t border-white/10 pt-2 font-sans text-[11px] leading-relaxed text-neutral-400">
                  {activePopup.feature.notes}
                </div>
              )}
            </dl>
          )}

          {activePopup.kind === 'hex' && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-white/12 pt-3 font-mono text-[11px]">
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">Count</dt>
                <dd className="text-sky-300">{activePopup.cell.count}</dd>
              </div>
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">
                  Mean Value
                </dt>
                <dd className="text-neutral-200">
                  {activePopup.cell.meanValue}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[9px] uppercase text-neutral-500">
                  Hex Center (Lon, Lat)
                </dt>
                <dd className="text-neutral-400">
                  {activePopup.cell.center[0]}, {activePopup.cell.center[1]}
                </dd>
              </div>
            </dl>
          )}

          {activePopup.kind === 'region' && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-white/12 pt-3 font-mono text-[11px]">
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">ISO</dt>
                <dd className="text-neutral-200">{activePopup.iso}</dd>
              </div>
              <div>
                <dt className="text-[9px] uppercase text-neutral-500">Group</dt>
                <dd className="text-neutral-300">{activePopup.group}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[9px] uppercase text-neutral-500">
                  Metric
                </dt>
                <dd className="text-sky-300">
                  {activePopup.metric.toLocaleString('en-US')}{' '}
                  {activePopup.unit}
                </dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
