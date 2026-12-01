'use client';

import { useEffect, useRef, useState } from 'react';
import {
  createMonochromeStyle,
  getVenueThemePalette,
  loadMapModules,
} from '@islegrid/maps';
import type {
  VenueInfoPoint,
  VenueLayerKey,
  VenueLayoutInput,
  VenueThemePreset,
} from '@islegrid/sdk';
import { buildCaribbeanBoundariesGeoJson } from '@/lib/workbench/datasets';

export interface VenueGeoContextProps {
  venue: VenueLayoutInput;
  layers: Record<VenueLayerKey, boolean>;
  theme: VenueThemePreset;
  onSelectInfo: (info: VenueInfoPoint | null) => void;
}

export function VenueGeoContext({
  venue,
  layers,
  theme,
  onSelectInfo,
}: VenueGeoContextProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let mapInstance: { remove: () => void } | null = null;

    async function init() {
      if (!container) return;
      const { maplibre } = await loadMapModules();
      if (cancelled) return;

      const palette = getVenueThemePalette(theme);
      const map = new maplibre.Map({
        container,
        style: createMonochromeStyle(buildCaribbeanBoundariesGeoJson()),
        center: [venue.location.longitude, venue.location.latitude],
        zoom: 17.3,
        pitch: 48,
        bearing: venue.location.bearingDeg ?? -18,
      });
      mapInstance = map;

      map.addControl(new maplibre.NavigationControl(), 'top-right');

      map.on('load', () => {
        if (cancelled) return;

        map.addSource('venue-boundary', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: { name: venue.name },
            geometry: {
              type: 'Polygon',
              coordinates: venue.boundary.coordinates.map((ring) =>
                ring.map(([lon, lat]) => [lon, lat]),
              ),
            },
          },
        });

        map.addSource('venue-footprint', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {
              name: venue.buildingFootprint.label ?? venue.name,
              height: venue.buildingFootprint.heightM,
              base: venue.buildingFootprint.baseElevationM ?? 0,
            },
            geometry: {
              type: 'Polygon',
              coordinates: venue.buildingFootprint.polygon.coordinates.map(
                (ring) => ring.map(([lon, lat]) => [lon, lat]),
              ),
            },
          },
        });

        map.addSource('venue-zones', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: venue.zones.map((z) => ({
              type: 'Feature' as const,
              properties: {
                id: z.id,
                name: z.name,
                kind: z.kind,
                height: (z.floorElevationM ?? 0) + z.heightM,
                base: z.floorElevationM ?? 0,
                color: z.color ?? palette.zoneColors[z.kind],
              },
              geometry: {
                type: 'Polygon' as const,
                coordinates: z.polygon.coordinates.map((ring) =>
                  ring.map(([lon, lat]) => [lon, lat]),
                ),
              },
            })),
          },
        });

        const poiFeatures = [
          ...(layers.entrances
            ? venue.entrances.map((e) => ({
                type: 'Feature' as const,
                properties: {
                  id: e.id,
                  layer: 'entrances',
                  name: e.name,
                  subtitle: `Entrance · ${e.gateCode ?? e.role}`,
                  color: palette.markers.entrance,
                },
                geometry: {
                  type: 'Point' as const,
                  coordinates: [e.coordinates[0], e.coordinates[1]],
                },
              }))
            : []),
          ...(layers.bathrooms
            ? venue.bathrooms.map((b) => ({
                type: 'Feature' as const,
                properties: {
                  id: b.id,
                  layer: 'bathrooms',
                  name: b.name,
                  subtitle: `Restrooms · Level ${b.level ?? 1}`,
                  color: palette.markers.bathroom,
                },
                geometry: {
                  type: 'Point' as const,
                  coordinates: [b.coordinates[0], b.coordinates[1]],
                },
              }))
            : []),
          ...(layers.emergencyExits
            ? venue.emergencyExits.map((ex) => ({
                type: 'Feature' as const,
                properties: {
                  id: ex.id,
                  layer: 'emergencyExits',
                  name: ex.name,
                  subtitle: `Emergency exit · ${ex.exitCode}`,
                  color: palette.markers.emergencyExit,
                },
                geometry: {
                  type: 'Point' as const,
                  coordinates: [ex.coordinates[0], ex.coordinates[1]],
                },
              }))
            : []),
          ...(layers.accessibility
            ? venue.accessibility.map((a) => ({
                type: 'Feature' as const,
                properties: {
                  id: a.id,
                  layer: 'accessibility',
                  name: a.name,
                  subtitle: `Accessibility · ${a.kind.replace(/_/g, ' ')}`,
                  color: palette.markers.accessibility,
                },
                geometry: {
                  type: 'Point' as const,
                  coordinates: [a.coordinates[0], a.coordinates[1]],
                },
              }))
            : []),
        ];

        map.addSource('venue-pois', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: poiFeatures,
          },
        });

        if (layers.footprint) {
          map.addLayer({
            id: 'venue-boundary-line',
            type: 'line',
            source: 'venue-boundary',
            paint: {
              'line-color': palette.boundary,
              'line-width': 2,
              'line-dasharray': [3, 2],
            },
          });

          map.addLayer({
            id: 'venue-footprint-3d',
            type: 'fill-extrusion',
            source: 'venue-footprint',
            paint: {
              'fill-extrusion-color': palette.footprint,
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 0.32,
            },
          });
        }

        if (layers.zones) {
          map.addLayer({
            id: 'venue-zones-3d',
            type: 'fill-extrusion',
            source: 'venue-zones',
            paint: {
              'fill-extrusion-color': ['get', 'color'],
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 0.82,
            },
          });
        }

        map.addLayer({
          id: 'venue-pois-circle',
          type: 'circle',
          source: 'venue-pois',
          paint: {
            'circle-radius': 6,
            'circle-color': ['get', 'color'],
            'circle-stroke-color': '#000000',
            'circle-stroke-width': 1.5,
          },
        });

        map.on('click', 'venue-pois-circle', (evt) => {
          const feat = evt.features?.[0];
          const props = feat?.properties as
            | {
                id?: string;
                layer?: VenueLayerKey;
                name?: string;
                subtitle?: string;
              }
            | undefined;
          if (!props?.id || !props.name || !props.layer) return;
          onSelectInfo({
            id: props.id,
            layer: props.layer,
            title: props.name,
            subtitle: props.subtitle ?? props.layer,
            coordinates: [evt.lngLat.lng, evt.lngLat.lat],
            details: [
              {
                label: 'Coordinates (EPSG:4326)',
                value: `${evt.lngLat.lng.toFixed(5)}, ${evt.lngLat.lat.toFixed(5)}`,
              },
            ],
            safetyWarning:
              props.layer === 'emergencyExits' &&
              !venue.operatorApproval.approved
                ? 'Unapproved layout: do NOT use for real emergency navigation.'
                : undefined,
          });
        });

        setReady(true);
      });
    }

    void init();

    return () => {
      cancelled = true;
      mapInstance?.remove();
    };
  }, [venue, layers, theme, onSelectInfo]);

  return (
    <div className="relative h-full w-full overflow-hidden border border-white/15 bg-black">
      <div
        ref={containerRef}
        aria-label={`MapLibre geographic extrusion context for ${venue.name}`}
        className="h-full w-full"
      />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/80 font-mono text-xs uppercase tracking-[0.14em] text-neutral-400">
          Loading MapLibre geographic context…
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 border border-white/15 bg-black/80 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
        MapLibre GL · EPSG:4326 · {venue.location.longitude.toFixed(4)},{' '}
        {venue.location.latitude.toFixed(4)}
      </div>
    </div>
  );
}
