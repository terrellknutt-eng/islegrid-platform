'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createMonochromeStyle, loadMapModules } from '@islegrid/maps';
import type { VenueLayoutResponseV1 } from '@islegrid/sdk';
import { MAPLIBRE_WORKER_URL } from '@/lib/api-config';
import { buildCaribbeanBoundariesGeoJson } from '@/lib/workbench/datasets';
import { CollapsiblePanel } from '@/components/collapsible-panel';

interface VenueExterior3DMapProps {
  layout: VenueLayoutResponseV1;
  venueName: string;
}

interface SelectedBuilding {
  name: string;
  heightM: number;
  heightSource: string;
  areaM2: number | null;
  isVenueFootprint: boolean;
}

export function VenueExterior3DMap({
  layout,
  venueName,
}: VenueExterior3DMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedBuilding | null>(null);
  const [is3D, setIs3D] = useState(true);

  const buildingsGeoJson = useMemo(() => {
    const rawBuildings = layout.local_geometry?.buildings ?? [];
    const features = rawBuildings
      .filter((b) => Boolean(b.geometry))
      .map((b) => {
        const props =
          (b.properties as Record<string, unknown> | undefined) ?? b;
        return {
          type: 'Feature' as const,
          geometry: b.geometry as { type: string; coordinates: unknown },
          properties: {
            name: String(props.name ?? 'Unnamed OSM building'),
            height_m: typeof props.height_m === 'number' ? props.height_m : 6.0,
            height_source: String(
              props.height_source ?? 'estimated_by_building_type',
            ),
            area_m2: typeof props.area_m2 === 'number' ? props.area_m2 : null,
            is_venue_footprint: Boolean(props.is_venue_footprint),
          },
        };
      });
    return { type: 'FeatureCollection' as const, features };
  }, [layout]);

  const anchor = layout.geo_anchor;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !anchor) return;
    let disposed = false;
    let mapInstance: { remove: () => void } | null = null;

    async function init() {
      try {
        const mods = await loadMapModules();
        if (disposed || !container) return;
        mods.maplibre.setWorkerUrl(MAPLIBRE_WORKER_URL);

        const map = new mods.maplibre.Map({
          container,
          style: createMonochromeStyle(buildCaribbeanBoundariesGeoJson()),
          center: [anchor!.longitude, anchor!.latitude],
          zoom: 16.5,
          pitch: is3D ? 55 : 0,
          bearing: is3D ? -20 : 0,
          attributionControl: false,
        });
        mapInstance = map;
        map.addControl(
          new mods.maplibre.NavigationControl({ visualizePitch: true }),
          'top-right',
        );

        map.on('load', () => {
          if (disposed) return;

          map.addSource('exterior-buildings', {
            type: 'geojson',
            data: buildingsGeoJson as never,
          });

          map.addLayer({
            id: 'exterior-buildings-3d',
            type: 'fill-extrusion',
            source: 'exterior-buildings',
            paint: {
              'fill-extrusion-color': [
                'case',
                ['boolean', ['get', 'is_venue_footprint'], false],
                '#ffffff',
                '#52525b',
              ],
              'fill-extrusion-height': is3D
                ? ['coalesce', ['get', 'height_m'], 6]
                : 0.2,
              'fill-extrusion-base': 0,
              'fill-extrusion-opacity': 0.88,
            },
          });

          map.addLayer({
            id: 'exterior-buildings-outline',
            type: 'line',
            source: 'exterior-buildings',
            paint: {
              'line-color': [
                'case',
                ['boolean', ['get', 'is_venue_footprint'], false],
                '#ffffff',
                '#a1a1aa',
              ],
              'line-width': [
                'case',
                ['boolean', ['get', 'is_venue_footprint'], false],
                2,
                0.75,
              ],
            },
          });

          map.addSource('venue-anchor', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'Point',
                    coordinates: [anchor!.longitude, anchor!.latitude],
                  },
                  properties: { name: venueName },
                },
              ],
            },
          });

          map.addLayer({
            id: 'venue-anchor-dot',
            type: 'circle',
            source: 'venue-anchor',
            paint: {
              'circle-radius': 7,
              'circle-color': '#38bdf8',
              'circle-stroke-color': '#000000',
              'circle-stroke-width': 2,
            },
          });

          map.on('click', 'exterior-buildings-3d', (ev) => {
            const feat = ev.features?.[0];
            if (!feat?.properties) return;
            const p = feat.properties as Record<string, unknown>;
            setSelected({
              name: String(p.name ?? 'Unnamed OSM building'),
              heightM: Number(p.height_m ?? 6),
              heightSource: String(
                p.height_source ?? 'estimated_by_building_type',
              ),
              areaM2:
                p.area_m2 !== undefined && p.area_m2 !== null
                  ? Number(p.area_m2)
                  : null,
              isVenueFootprint: Boolean(p.is_venue_footprint),
            });
          });
          map.on('mouseenter', 'exterior-buildings-3d', () => {
            map.getCanvas().style.cursor = 'pointer';
          });
          map.on('mouseleave', 'exterior-buildings-3d', () => {
            map.getCanvas().style.cursor = '';
          });
        });
      } catch (err) {
        if (!disposed) {
          setMapError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize MapLibre 3D exterior context.',
          );
        }
      }
    }

    void init();
    return () => {
      disposed = true;
      mapInstance?.remove();
    };
  }, [anchor, buildingsGeoJson, is3D, venueName]);

  if (!anchor) {
    return (
      <div className="border border-white/15 bg-black p-6 text-xs text-neutral-400">
        Geographic anchor unavailable for this venue.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & 2D / 3D pitch toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="border border-white bg-white px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-black">
              3D exterior context
            </span>
            <span className="border border-sky-400/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-sky-300">
              Estimated heights
            </span>
          </div>
          <h2 className="mt-2 text-lg font-medium text-white">{venueName}</h2>
          <p className="mt-1 font-mono text-[11px] text-neutral-400">
            {buildingsGeoJson.features.length} observed OSM footprints (250 m
            radius) · EPSG:4326 {anchor.latitude.toFixed(5)}°N,{' '}
            {anchor.longitude.toFixed(5)}°E
          </p>
        </div>

        <div
          role="group"
          aria-label="Exterior projection mode"
          className="inline-flex border border-white/20"
        >
          <button
            type="button"
            aria-pressed={is3D}
            onClick={() => setIs3D(true)}
            className={`px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] ${
              is3D ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'
            }`}
          >
            3D Extrusion
          </button>
          <button
            type="button"
            aria-pressed={!is3D}
            onClick={() => setIs3D(false)}
            className={`border-l border-white/20 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] ${
              !is3D
                ? 'bg-white text-black'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            2D Footprints
          </button>
        </div>
      </div>

      {/* Disclosed estimated height & safety banner */}
      <div
        role="note"
        className="border border-white/20 bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-neutral-300"
      >
        <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.14em] text-sky-300">
          Estimated height legend:
        </span>
        Footprints are observed OpenStreetMap geometry (
        {layout.attribution.license}). Heights are{' '}
        <code className="text-white">estimated_by_building_type</code> for
        illustrative 3D context only — never use for safety-critical navigation.
      </div>

      {/* MapLibre 3D extrusion viewport */}
      {mapError ? (
        <div
          role="alert"
          className="border border-white/25 p-6 text-xs text-neutral-300"
        >
          3D exterior map error: {mapError}
        </div>
      ) : (
        <div className="relative h-[440px] w-full border border-white/15 bg-black sm:h-[500px]">
          <div ref={containerRef} className="h-full w-full" />
          {/* Legend overlay */}
          <div className="pointer-events-none absolute bottom-3 left-3 border border-white/20 bg-black/85 px-3 py-2 font-mono text-[10px] text-neutral-300 backdrop-blur-sm">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 bg-white" />
              <span>Matched venue footprint</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 bg-zinc-600" />
              <span>Surrounding OSM buildings (est. height)</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-400" />
              <span>Source-backed venue anchor</span>
            </div>
          </div>
        </div>
      )}

      {/* Clicked building inspector */}
      {selected && (
        <div className="border border-white/15 bg-white/[0.03] p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-white">{selected.name}</p>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="font-mono text-[10px] uppercase text-neutral-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-neutral-300">
            Height: {selected.heightM} m ({selected.heightSource})
            {selected.areaM2 !== null ? ` · Area: ${selected.areaM2} m²` : ''}
            {selected.isVenueFootprint ? ' · Matched venue footprint' : ''}
          </p>
        </div>
      )}

      {/* Unavailable optional attributes (never blocks exterior map) */}
      <CollapsiblePanel
        title="Unavailable interior & safety attributes"
        badge={`${layout.availability.required_evidence.length} unavailable`}
        compact
        defaultOpen={false}
      >
        <p className="text-xs text-neutral-400">
          {layout.approval_status.safety_note}
        </p>
        <ul className="mt-2.5 grid gap-1.5 font-mono text-[11px] text-neutral-400 sm:grid-cols-2">
          {layout.availability.required_evidence.map((item) => (
            <li key={item}>• {item}: unavailable</li>
          ))}
        </ul>
      </CollapsiblePanel>
    </div>
  );
}
