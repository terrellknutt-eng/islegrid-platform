'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createMonochromeStyle, loadMapModules } from '@islegrid/maps';
import type { VenueRecord } from '@islegrid/sdk';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { buildCaribbeanBoundariesGeoJson } from '@/lib/workbench/datasets';

interface PinEditorMapProps {
  venues: readonly VenueRecord[];
  activeCoordinates: [number, number];
  selectedVenueId: string | null;
  canEditPin: boolean;
  onCoordinatesChange: (coords: [number, number]) => void;
  onSelectVenue: (venue: VenueRecord) => void;
}

const VENUES_SOURCE_ID = 'admin-venues-source';
const VENUES_LAYER_ID = 'admin-venues-layer';

export function PinEditorMap({
  venues,
  activeCoordinates,
  selectedVenueId,
  canEditPin,
  onCoordinatesChange,
  onSelectVenue,
}: PinEditorMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const canEditRef = useRef(canEditPin);
  const onCoordsRef = useRef(onCoordinatesChange);
  const onSelectRef = useRef(onSelectVenue);
  const venuesRef = useRef(venues);

  useEffect(() => {
    canEditRef.current = canEditPin;
    onCoordsRef.current = onCoordinatesChange;
    onSelectRef.current = onSelectVenue;
    venuesRef.current = venues;
  });

  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(8.2);
  const [mapError, setMapError] = useState<string | null>(null);

  const boundaries = useMemo(() => buildCaribbeanBoundariesGeoJson(), []);

  const venuesGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: venues.map((v) => ({
        type: 'Feature',
        id: v.id,
        properties: {
          id: v.id,
          name: v.name,
          status: v.verification_status,
          selected: v.id === selectedVenueId,
        },
        geometry: {
          type: 'Point',
          coordinates: [v.coordinates[0], v.coordinates[1]],
        },
      })),
    }),
    [venues, selectedVenueId],
  );

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;
    let marker: Marker | null = null;

    async function init() {
      try {
        const mods = await loadMapModules();
        if (cancelled || !container) return;
        mods.maplibre.setWorkerUrl('/maplibre-worker.js');

        map = new mods.maplibre.Map({
          container,
          style: createMonochromeStyle(boundaries),
          center: [activeCoordinates[0], activeCoordinates[1]],
          zoom: 8.2,
          minZoom: 4,
          maxZoom: 16,
          attributionControl: false,
        });

        // Custom crisp monochrome pin marker
        const pinEl = document.createElement('div');
        pinEl.style.width = '16px';
        pinEl.style.height = '16px';
        pinEl.style.borderRadius = '9999px';
        pinEl.style.border = '2px solid #ffffff';
        pinEl.style.backgroundColor = '#38bdf8';
        pinEl.style.boxShadow = '0 0 0 3px rgba(0,0,0,0.85)';
        pinEl.style.cursor = canEditRef.current ? 'grab' : 'default';

        marker = new mods.maplibre.Marker({
          element: pinEl,
          draggable: canEditRef.current,
        })
          .setLngLat([activeCoordinates[0], activeCoordinates[1]])
          .addTo(map);

        marker.on('dragend', () => {
          if (!marker || !canEditRef.current) return;
          const ll = marker.getLngLat();
          onCoordsRef.current([
            Number(ll.lng.toFixed(6)),
            Number(ll.lat.toFixed(6)),
          ]);
        });

        map.on('load', () => {
          if (cancelled || !map) return;
          map.addSource(VENUES_SOURCE_ID, {
            type: 'geojson',
            data: venuesGeoJson,
          });
          map.addLayer({
            id: VENUES_LAYER_ID,
            type: 'circle',
            source: VENUES_SOURCE_ID,
            paint: {
              'circle-radius': [
                'case',
                ['boolean', ['get', 'selected'], false],
                7,
                5,
              ],
              'circle-color': [
                'match',
                ['get', 'status'],
                'approved',
                '#ffffff',
                'pending',
                '#38bdf8',
                '#737373',
              ],
              'circle-stroke-color': '#000000',
              'circle-stroke-width': 1.5,
            },
          });

          map.on('click', VENUES_LAYER_ID, (event) => {
            const id = event.features?.[0]?.properties?.id as
              string | undefined;
            if (!id) return;
            const match = venuesRef.current.find((v) => v.id === id);
            if (match) onSelectRef.current(match);
          });

          map.on('click', (event) => {
            if (!canEditRef.current || !map) return;
            const hits = map.queryRenderedFeatures(event.point, {
              layers: [VENUES_LAYER_ID],
            });
            if (hits.length > 0) return;
            const lng = Number(event.lngLat.lng.toFixed(6));
            const lat = Number(event.lngLat.lat.toFixed(6));
            onCoordsRef.current([lng, lat]);
          });

          map.on('zoomend', () => {
            if (map) setZoom(Number(map.getZoom().toFixed(1)));
          });

          mapRef.current = map;
          markerRef.current = marker;
          setReady(true);
        });
      } catch (err) {
        if (!cancelled) {
          setMapError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize MapLibre pin editor.',
          );
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
      marker?.remove();
      map?.remove();
      mapRef.current = null;
      markerRef.current = null;
      setReady(false);
    };
    // Static boundaries; activeCoordinates and venues sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const src = map.getSource(VENUES_SOURCE_ID) as
      { setData?: (d: GeoJSON.FeatureCollection) => void } | undefined;
    src?.setData?.(venuesGeoJson);
  }, [ready, venuesGeoJson]);

  useEffect(() => {
    const marker = markerRef.current;
    const map = mapRef.current;
    if (!ready || !marker || !map) return;
    marker.setLngLat([activeCoordinates[0], activeCoordinates[1]]);
    marker.setDraggable(canEditPin);
    marker.getElement().style.cursor = canEditPin ? 'grab' : 'default';
  }, [ready, activeCoordinates, canEditPin]);

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 220 });
  };

  const handleCenterOnPin = () => {
    mapRef.current?.flyTo({
      center: [activeCoordinates[0], activeCoordinates[1]],
      zoom: 11.5,
      duration: 450,
    });
  };

  return (
    <div className="relative h-[360px] w-full overflow-hidden border border-white/15 bg-[#050505] lg:h-[460px]">
      <div
        ref={hostRef}
        className="h-full w-full"
        aria-label="Interactive venue pin adjustment map"
      />

      {!ready && !mapError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#050505]">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-neutral-500">
            Initializing pin map…
          </p>
        </div>
      )}

      {mapError && (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center bg-[#050505] p-6 text-center text-xs text-neutral-400"
        >
          {mapError}
        </div>
      )}

      <div
        role="group"
        aria-label="Pin map controls"
        className="absolute right-3 top-3 z-10 flex flex-col border border-white/20 bg-black/90"
      >
        <button
          type="button"
          onClick={() => handleZoom(1)}
          aria-label="Zoom in"
          className="flex h-8 w-8 items-center justify-center font-mono text-sm text-white hover:bg-white hover:text-black"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => handleZoom(-1)}
          aria-label="Zoom out"
          className="flex h-8 w-8 items-center justify-center border-t border-white/20 font-mono text-sm text-white hover:bg-white hover:text-black"
        >
          −
        </button>
        <button
          type="button"
          onClick={handleCenterOnPin}
          aria-label="Center on active pin"
          className="flex h-8 w-8 items-center justify-center border-t border-white/20 font-mono text-[10px] uppercase text-neutral-300 hover:bg-white hover:text-black"
        >
          Pin
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 border border-white/15 bg-black/85 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-300">
        <span>
          Pin: {activeCoordinates[0].toFixed(4)},{' '}
          {activeCoordinates[1].toFixed(4)}
        </span>
        <span className="text-neutral-600">·</span>
        <span>Zoom {zoom}</span>
        <span className="text-neutral-600">·</span>
        <span className="text-neutral-400">
          {canEditPin ? 'Click or drag pin to move' : 'Read-only map'}
        </span>
      </div>
    </div>
  );
}
