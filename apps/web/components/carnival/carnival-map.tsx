'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createMonochromeStyle, loadMapModules } from '@islegrid/maps';
import type { FestivalIntelligenceResponse } from '@islegrid/sdk';
import type { IControl, Map as MapLibreMap } from 'maplibre-gl';
import type { MapboxOverlay } from '@deck.gl/mapbox';
import { buildCaribbeanBoundariesGeoJson } from '@/lib/workbench/datasets';

export interface CarnivalLayerToggles {
  closures: boolean;
  routes: boolean;
  buffers: boolean;
  catchments: boolean;
  events: boolean;
  parking: boolean;
  commercial: boolean;
}

interface CarnivalMapProps {
  data: FestivalIntelligenceResponse;
  layers: CarnivalLayerToggles;
  bufferMeters: number;
  catchmentMeters: number;
}

const DEFAULT_BBOX: [[number, number], [number, number]] = [
  [-76.86, 17.95],
  [-76.7, 18.07],
];

export function CarnivalMap({
  data,
  layers,
  bufferMeters,
  catchmentMeters,
}: CarnivalMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const modsRef = useRef<Awaited<ReturnType<typeof loadMapModules>> | null>(
    null,
  );

  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [hoverText, setHoverText] = useState<string | null>(null);
  const [zoom, setZoom] = useState(12.2);

  const basemapBoundaries = useMemo(
    () => buildCaribbeanBoundariesGeoJson(),
    [],
  );

  const studyBounds = useMemo<[[number, number], [number, number]]>(() => {
    const b = data.festival.study_bbox;
    if (b && b.length === 4) {
      return [
        [b[0], b[1]],
        [b[2], b[3]],
      ];
    }
    return DEFAULT_BBOX;
  }, [data.festival.study_bbox]);

  // Filter pre-computed backend buffer & catchment GeoJSON by selected radius (no geometry math).
  const activeBuffers = useMemo<GeoJSON.FeatureCollection>(() => {
    const fc = data.layers.corridor_buffers as {
      features?: GeoJSON.Feature[];
    };
    return {
      type: 'FeatureCollection',
      features: (fc.features ?? []).filter(
        (f) => Number(f.properties?.buffer_m) === bufferMeters,
      ),
    };
  }, [data.layers.corridor_buffers, bufferMeters]);

  const activeCatchments = useMemo<GeoJSON.FeatureCollection>(() => {
    const fc = data.layers.venue_catchments as {
      features?: GeoJSON.Feature[];
    };
    return {
      type: 'FeatureCollection',
      features: (fc.features ?? []).filter(
        (f) => Number(f.properties?.radius_m) === catchmentMeters,
      ),
    };
  }, [data.layers.venue_catchments, catchmentMeters]);

  const parkingFeatures = useMemo<GeoJSON.FeatureCollection>(() => {
    const fc = data.layers.infrastructure as { features?: GeoJSON.Feature[] };
    return {
      type: 'FeatureCollection',
      features: (fc.features ?? []).filter(
        (f) => f.properties?.group === 'parking',
      ),
    };
  }, [data.layers.infrastructure]);

  const commercialFeatures = useMemo<GeoJSON.FeatureCollection>(() => {
    const fc = data.layers.infrastructure as { features?: GeoJSON.Feature[] };
    return {
      type: 'FeatureCollection',
      features: (fc.features ?? []).filter(
        (f) => f.properties?.group === 'commercial',
      ),
    };
  }, [data.layers.infrastructure]);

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
          center: [
            (studyBounds[0][0] + studyBounds[1][0]) / 2,
            (studyBounds[0][1] + studyBounds[1][1]) / 2,
          ],
          zoom: 12.2,
          minZoom: 8,
          maxZoom: 16,
          attributionControl: false,
        });

        overlay = new mods.overlay.MapboxOverlay({
          interleaved: false,
          layers: [],
        });

        map.on('load', () => {
          if (cancelled || !map || !overlay) return;
          map.addControl(overlay as unknown as IControl);
          map.fitBounds(studyBounds, { padding: 36, duration: 0 });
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
              : 'Unable to initialize Carnival WebGL map.',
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

  useEffect(() => {
    const overlay = overlayRef.current;
    const mods = modsRef.current;
    if (!ready || !overlay || !mods) return;

    const { GeoJsonLayer } = mods.layers;
    const deckLayers = [];

    // Corridor buffer polygons (estimated)
    if (layers.buffers && activeBuffers.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'carnival-buffers',
          data: activeBuffers,
          pickable: false,
          stroked: true,
          filled: true,
          lineWidthMinPixels: 1,
          getFillColor: [56, 189, 248, 36],
          getLineColor: [56, 189, 248, 125],
        }),
      );
    }

    // Venue commercial/sponsor catchments (estimated)
    if (layers.catchments && activeCatchments.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'carnival-catchments',
          data: activeCatchments,
          pickable: true,
          stroked: true,
          filled: true,
          lineWidthMinPixels: 1.25,
          getFillColor: [245, 158, 11, 28],
          getLineColor: [245, 158, 11, 180],
          onHover: (info) => {
            const p = info.object?.properties as
              Record<string, unknown> | undefined;
            if (!p?.venue_name) {
              setHoverText(null);
              return;
            }
            setHoverText(
              `Catchment (${p.radius_m} m) · ${p.venue_name} [estimated]`,
            );
          },
        }),
      );
    }

    // Official road closures (observed, NOT parade route)
    if (layers.closures) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'carnival-closures',
          data: data.layers
            .closure_corridors as unknown as GeoJSON.FeatureCollection,
          pickable: true,
          stroked: true,
          filled: false,
          lineWidthMinPixels: 2.5,
          getLineColor: [255, 255, 255, 235],
          onHover: (info) => {
            const p = info.object?.properties as
              Record<string, unknown> | undefined;
            if (!p) {
              setHoverText(null);
              return;
            }
            const name = String(p.street_name ?? p.name ?? 'Official closure');
            const extent = String(p.extent_type ?? '');
            setHoverText(
              `Official Closure: ${name}${extent ? ` (${extent})` : ''} [observed]`,
            );
          },
        }),
      );
    }

    // Verified parade routes (observed; empty when not published)
    if (layers.routes) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'carnival-routes',
          data: data.layers.routes as unknown as GeoJSON.FeatureCollection,
          pickable: true,
          stroked: true,
          filled: false,
          lineWidthMinPixels: 3,
          getLineColor: [56, 189, 248, 255],
        }),
      );
    }

    // OSM commercial infrastructure (observed)
    if (layers.commercial && commercialFeatures.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'carnival-commercial',
          data: commercialFeatures,
          pickable: false,
          pointType: 'circle',
          pointRadiusUnits: 'pixels',
          getPointRadius: 2.5,
          getFillColor: [163, 163, 163, 150],
        }),
      );
    }

    // OSM parking facilities (observed)
    if (layers.parking && parkingFeatures.features.length > 0) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'carnival-parking',
          data: parkingFeatures,
          pickable: true,
          pointType: 'circle',
          pointRadiusUnits: 'pixels',
          getPointRadius: 3.5,
          getFillColor: [56, 189, 248, 210],
          getLineColor: [0, 0, 0, 200],
          lineWidthMinPixels: 0.75,
          onHover: (info) => {
            const p = info.object?.properties as
              Record<string, unknown> | undefined;
            if (!p) {
              setHoverText(null);
              return;
            }
            setHoverText(
              `Parking (${String(p.name ?? p.tag ?? 'OSM amenity=parking')}) [observed]`,
            );
          },
        }),
      );
    }

    // Mapped festival events (observed)
    if (layers.events) {
      deckLayers.push(
        new GeoJsonLayer({
          id: 'carnival-events',
          data: data.layers.events as unknown as GeoJSON.FeatureCollection,
          pickable: true,
          pointType: 'circle',
          pointRadiusUnits: 'pixels',
          stroked: true,
          filled: true,
          lineWidthMinPixels: 2,
          getPointRadius: 7,
          getFillColor: [255, 255, 255, 255],
          getLineColor: [0, 0, 0, 255],
          onHover: (info) => {
            const p = info.object?.properties as
              Record<string, unknown> | undefined;
            if (!p?.name) {
              setHoverText(null);
              return;
            }
            setHoverText(
              `${String(p.name)} · ${String(p.venue_name ?? '')} [observed]`,
            );
          },
        }),
      );
    }

    overlay.setProps({ layers: deckLayers });
  }, [
    ready,
    data,
    layers,
    activeBuffers,
    activeCatchments,
    parkingFeatures,
    commercialFeatures,
  ]);

  return (
    <div className="relative h-[420px] w-full overflow-hidden border border-white/15 bg-[#050505] sm:h-[480px]">
      <div
        ref={hostRef}
        className="h-full w-full"
        aria-label="Carnival spatial intelligence map"
      />

      {!ready && !mapError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#050505]">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-neutral-500">
            Loading festival layers…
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

      <div
        role="group"
        aria-label="Map zoom controls"
        className="absolute right-3 top-3 z-10 flex flex-col border border-white/20 bg-black/90"
      >
        <button
          type="button"
          onClick={() =>
            mapRef.current?.easeTo({
              zoom: (mapRef.current?.getZoom() ?? 12) + 1,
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
              zoom: (mapRef.current?.getZoom() ?? 12) - 1,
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
          onClick={() =>
            mapRef.current?.fitBounds(studyBounds, {
              padding: 36,
              duration: 450,
            })
          }
          aria-label="Fit festival study area"
          className="flex h-8 w-8 items-center justify-center border-t border-white/20 font-mono text-[10px] uppercase text-neutral-300 hover:bg-white hover:text-black"
        >
          Fit
        </button>
      </div>

      {hoverText && (
        <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-[calc(100%-4rem)] border border-white/25 bg-black/90 px-3 py-1.5 font-mono text-[11px] text-white">
          {hoverText}
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 border border-white/20 bg-black/90 px-3 py-2 font-mono text-[10px] text-neutral-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-3 bg-white" />
          Closures (observed)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full border border-black bg-white" />
          Events (observed)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full bg-sky-400" />
          Parking (OSM)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 border border-amber-400 bg-amber-400/25" />
          Catchment {catchmentMeters} m (est.)
        </span>
        <span className="text-neutral-500">
          · Buffer {bufferMeters} m · Zoom {zoom}
        </span>
      </div>
    </div>
  );
}
