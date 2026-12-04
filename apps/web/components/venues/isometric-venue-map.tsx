'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadMapModules } from '@islegrid/maps';
import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import { buildCaribbeanBoundariesGeoJson } from '@/lib/workbench/datasets';
import { groupVenues, venueOptionLabel } from '@/lib/venue-groups';

export type IsometricBrandPreset =
  'islegrid-light' | 'islegrid-dark' | 'jamaicahub' | 'custom';

export type VenueViewMode = 'isometric' | 'layout-2d' | 'heat';

export interface VenueExteriorFeature {
  type: 'Feature';
  properties: {
    feature_id?: string;
    name?: string | null;
    fclass?: string;
    type?: string | null;
    area_m2?: number;
    height_m?: number;
    height_source?: string;
    height_note?: string;
    is_venue_footprint?: boolean;
    data_kind?: string;
    license?: string;
    [key: string]: unknown;
  };
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: unknown;
  };
}

export interface VenueLayoutV1Payload {
  venue_id: string;
  layout_version: string;
  geo_anchor: {
    crs: string;
    longitude: number;
    latitude: number;
    country_iso: string;
  };
  local_geometry: {
    units: string;
    origin: [number, number];
    buildings: VenueExteriorFeature[];
    zones: unknown[];
  };
  approval_status: {
    status: string;
    operator_approved: boolean;
    plan_reference?: string | null;
    safety_note?: string | null;
  };
  attribution: {
    source: string;
    source_url?: string | null;
    license: string;
    data_kind: string;
  };
  availability: {
    status: string;
    reason?: string | null;
    required_evidence?: string[];
  };
  last_verified_at?: string | null;
  verified_by?: string | null;
}

export interface VenueSummaryOption {
  venue_id: string;
  name: string;
  parish: string | null;
  community?: string | null;
  category: string;
  has_3d_exterior?: boolean;
  longitude: number | null;
  latitude: number | null;
}

export interface HeatmapFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: { type: string; coordinates: unknown } | null;
    properties: Record<string, unknown>;
  }>;
}

interface BrandPalette {
  id: IsometricBrandPreset;
  label: string;
  isDark: boolean;
  canvasBg: string;
  tileUrl: string;
  buildingBase: string;
  buildingHighlight: string;
  buildingRoofTint: string;
  shadowColor: string;
  accent: string;
  accentText: string;
  ringColor: string;
  heatmapStops: [number, string][];
}

function getBrandPalette(
  preset: IsometricBrandPreset,
  customAccent: string,
): BrandPalette {
  if (preset === 'islegrid-dark') {
    return {
      id: preset,
      label: 'ISLE GRID Dark',
      isDark: true,
      canvasBg: '#0c0c0d',
      tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      buildingBase: '#27272a',
      buildingHighlight: '#f4f4f5',
      buildingRoofTint: '#3f3f46',
      shadowColor: 'rgba(0, 0, 0, 0.55)',
      accent: '#ffffff',
      accentText: '#000000',
      ringColor: '#ffffff',
      heatmapStops: [
        [0, 'rgba(255,255,255,0)'],
        [0.4, 'rgba(148,163,184,0.35)'],
        [0.8, 'rgba(226,232,240,0.65)'],
        [1, 'rgba(255,255,255,0.88)'],
      ],
    };
  }
  if (preset === 'jamaicahub') {
    return {
      id: preset,
      label: 'JamaicaHub',
      isDark: false,
      canvasBg: '#f4f5f4',
      tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      buildingBase: '#ebecea',
      buildingHighlight: '#ffffff',
      buildingRoofTint: '#f7f8f7',
      shadowColor: 'rgba(16, 24, 20, 0.14)',
      accent: '#ec4899',
      accentText: '#ffffff',
      ringColor: '#10b981',
      heatmapStops: [
        [0, 'rgba(16,185,129,0)'],
        [0.4, 'rgba(16,185,129,0.35)'],
        [0.75, 'rgba(236,72,153,0.55)'],
        [1, 'rgba(219,39,119,0.82)'],
      ],
    };
  }
  if (preset === 'custom') {
    return {
      id: preset,
      label: 'Custom Client',
      isDark: false,
      canvasBg: '#f4f4f2',
      tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      buildingBase: '#e9e9e6',
      buildingHighlight: '#ffffff',
      buildingRoofTint: '#f8f8f6',
      shadowColor: 'rgba(15, 23, 42, 0.13)',
      accent: customAccent,
      accentText: '#ffffff',
      ringColor: customAccent,
      heatmapStops: [
        [0, 'rgba(0,0,0,0)'],
        [0.45, 'rgba(56,189,248,0.32)'],
        [0.8, 'rgba(37,99,235,0.55)'],
        [1, customAccent],
      ],
    };
  }
  // Default: ISLE GRID Light Architectural (clean white & light-grey buildings)
  return {
    id: 'islegrid-light',
    label: 'ISLE GRID',
    isDark: false,
    canvasBg: '#f3f3f0',
    tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    buildingBase: '#e8e8e4',
    buildingHighlight: '#ffffff',
    buildingRoofTint: '#f6f6f4',
    shadowColor: 'rgba(17, 17, 17, 0.13)',
    accent: '#111111',
    accentText: '#ffffff',
    ringColor: '#111111',
    heatmapStops: [
      [0, 'rgba(17,17,17,0)'],
      [0.35, 'rgba(100,116,139,0.32)'],
      [0.7, 'rgba(51,65,85,0.55)'],
      [1, 'rgba(15,23,42,0.8)'],
    ],
  };
}

function createArchitecturalStyle(
  palette: BrandPalette,
  showStreets: boolean,
): StyleSpecification {
  const sources: StyleSpecification['sources'] = {};
  const layers: StyleSpecification['layers'] = [
    {
      id: 'arch-ground',
      type: 'background',
      paint: { 'background-color': palette.canvasBg },
    },
  ];

  if (showStreets) {
    sources['osm-streets'] = {
      type: 'raster',
      tiles: [palette.tileUrl],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors (ODbL 1.0)',
    };
    layers.push({
      id: 'osm-streets-layer',
      type: 'raster',
      source: 'osm-streets',
      minzoom: 10,
      paint: palette.isDark
        ? {
            'raster-opacity': 0.24,
            'raster-saturation': -1,
            'raster-brightness-max': 0.35,
            'raster-contrast': 0.15,
          }
        : {
            'raster-opacity': 0.42,
            'raster-saturation': -1,
            'raster-brightness-min': 0.25,
            'raster-contrast': -0.18,
          },
    });
  }

  return {
    version: 8,
    name: `ISLE GRID Architectural (${palette.label})`,
    light: {
      anchor: 'viewport',
      color: '#ffffff',
      intensity: palette.isDark ? 0.35 : 0.48,
      position: [1.5, 215, 38],
    },
    sources,
    layers,
  };
}

/** Shifts polygon coordinates slightly SE to cast a subtle architectural ground shadow. */
function offsetCoords(coords: unknown, dLon: number, dLat: number): unknown {
  if (!Array.isArray(coords)) return coords;
  if (
    coords.length >= 2 &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number'
  ) {
    return [coords[0] + dLon, coords[1] + dLat];
  }
  return coords.map((item) => offsetCoords(item, dLon, dLat));
}

function buildShadowCollection(
  buildings: readonly VenueExteriorFeature[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: buildings.map((b) => {
      const h = Number(b.properties.height_m ?? 6);
      const scale = Math.min(2.2, Math.max(0.5, h / 10));
      return {
        type: 'Feature',
        properties: { height_m: h },
        geometry: {
          type: b.geometry.type,
          coordinates: offsetCoords(
            b.geometry.coordinates,
            0.000042 * scale,
            -0.000032 * scale,
          ),
        } as GeoJSON.Geometry,
      };
    }),
  };
}

function buildAnchorRing(
  lon: number,
  lat: number,
  radiusM = 48,
): GeoJSON.Feature {
  const steps = 48;
  const latRad = (lat * Math.PI) / 180;
  const dLat = radiusM / 111_132.92;
  const dLon = radiusM / (111_319.49 * Math.cos(latRad));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([lon + Math.cos(theta) * dLon, lat + Math.sin(theta) * dLat]);
  }
  return {
    type: 'Feature',
    properties: { kind: 'venue-anchor' },
    geometry: { type: 'Polygon', coordinates: [ring] },
  };
}

interface SelectedBuildingInfo {
  name: string;
  fclass: string;
  heightM: number;
  areaM2: number | null;
  isPrimary: boolean;
  heightNote: string;
  license: string;
}

interface IsometricVenueMapProps {
  venues: readonly VenueSummaryOption[];
  selectedVenueId: string;
  onSelectVenue: (venueId: string) => void;
  layout: VenueLayoutV1Payload | null;
  layoutLoading: boolean;
  heatmapData: HeatmapFeatureCollection | null;
  brandPreset: IsometricBrandPreset;
  onBrandPresetChange: (preset: IsometricBrandPreset) => void;
  customBrandName: string;
  onCustomBrandNameChange: (name: string) => void;
  customAccent: string;
  onCustomAccentChange: (hex: string) => void;
}

export function IsometricVenueMap({
  venues,
  selectedVenueId,
  onSelectVenue,
  layout,
  layoutLoading,
  heatmapData,
  brandPreset,
  onBrandPresetChange,
  customBrandName,
  onCustomBrandNameChange,
  customAccent,
  onCustomAccentChange,
}: IsometricVenueMapProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mapHostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<VenueViewMode>('isometric');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [venueLayersExpanded, setVenueLayersExpanded] = useState(true);
  const [contextLayersExpanded, setContextLayersExpanded] = useState(true);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);

  const [showBuildings, setShowBuildings] = useState(true);
  const [showShadows, setShowShadows] = useState(true);
  const [showStreets, setShowStreets] = useState(true);
  const [showAdminBoundaries, setShowAdminBoundaries] = useState(true);
  const [showAnchor, setShowAnchor] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [userCoords, setUserCoords] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState(false);

  const [selectedBuilding, setSelectedBuilding] =
    useState<SelectedBuildingInfo | null>(null);

  const is3D = viewMode === 'isometric';
  const adminBoundaries = useMemo(() => buildCaribbeanBoundariesGeoJson(), []);

  const palette = useMemo(
    () => getBrandPalette(brandPreset, customAccent),
    [brandPreset, customAccent],
  );

  const hasHeatmap = Boolean(heatmapData && heatmapData.features.length > 0);
  const activeVenue = useMemo(
    () => venues.find((v) => v.venue_id === selectedVenueId) ?? null,
    [venues, selectedVenueId],
  );

  const buildings = useMemo(
    () => layout?.local_geometry?.buildings ?? [],
    [layout],
  );

  const anchorLon =
    layout?.geo_anchor.longitude ?? activeVenue?.longitude ?? -76.7726;
  const anchorLat =
    layout?.geo_anchor.latitude ?? activeVenue?.latitude ?? 18.0014;

  // Sync fullscreen state with browser events.
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Initialize MapLibre GL JS once on client.
  useEffect(() => {
    const container = mapHostRef.current;
    if (!container) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;

    async function init() {
      try {
        const { maplibre } = await loadMapModules();
        if (cancelled || !container) return;
        maplibre.setWorkerUrl('/maplibre-worker.js');

        map = new maplibre.Map({
          container,
          style: createArchitecturalStyle(palette, showStreets),
          center: [anchorLon, anchorLat],
          zoom: 17.2,
          pitch: 56,
          bearing: -32,
          minZoom: 13.5,
          maxZoom: 20,
          attributionControl: false,
        });

        // Narrow telephoto FOV produces a refined orthographic / isometric architectural perspective.
        const fovCapable = map as unknown as {
          setVerticalFieldOfView?: (deg: number) => void;
        };
        if (typeof fovCapable.setVerticalFieldOfView === 'function') {
          fovCapable.setVerticalFieldOfView(26);
        }

        map.on('load', () => {
          if (cancelled || !map) return;
          mapRef.current = map;
          setMapReady(true);
        });
      } catch (err) {
        if (!cancelled) {
          setMapError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize 3D WebGL map.',
          );
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apply architectural layers whenever style, theme, venue buildings, or toggles change.
  const syncDataLayers = useCallback(
    (map: MapLibreMap) => {
      const buildingCollection: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: buildings as unknown as GeoJSON.Feature[],
      };
      const shadowCollection = buildShadowCollection(buildings);
      const anchorCollection: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [buildAnchorRing(anchorLon, anchorLat, 36)],
      };

      const upsertSource = (id: string, data: GeoJSON.FeatureCollection) => {
        const existing = map.getSource(id) as
          { setData?: (d: GeoJSON.FeatureCollection) => void } | undefined;
        if (existing?.setData) {
          existing.setData(data);
        } else {
          map.addSource(id, { type: 'geojson', data });
        }
      };

      upsertSource('arch-admin-boundaries', adminBoundaries);
      upsertSource('arch-shadows', shadowCollection);
      upsertSource('arch-buildings', buildingCollection);
      upsertSource('arch-anchor', anchorCollection);
      if (userCoords) {
        upsertSource('arch-user-location', {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { label: 'You are here' },
              geometry: { type: 'Point', coordinates: userCoords },
            },
          ],
        });
      }
      if (hasHeatmap && heatmapData) {
        upsertSource(
          'arch-heatmap',
          heatmapData as unknown as GeoJSON.FeatureCollection,
        );
      }

      if (!map.getLayer('arch-admin-boundaries-line')) {
        map.addLayer({
          id: 'arch-admin-boundaries-line',
          type: 'line',
          source: 'arch-admin-boundaries',
          minzoom: 0,
          maxzoom: 14.5,
          paint: {
            'line-color': palette.isDark
              ? 'rgba(255,255,255,0.28)'
              : 'rgba(17,17,17,0.22)',
            'line-width': 1.25,
            'line-dasharray': [5, 3],
          },
        });
      }

      if (!map.getLayer('arch-anchor-fill')) {
        map.addLayer({
          id: 'arch-anchor-fill',
          type: 'fill',
          source: 'arch-anchor',
          paint: {
            'fill-color': palette.ringColor,
            'fill-opacity': brandPreset === 'jamaicahub' ? 0.08 : 0.05,
          },
        });
      }
      if (!map.getLayer('arch-anchor-line')) {
        map.addLayer({
          id: 'arch-anchor-line',
          type: 'line',
          source: 'arch-anchor',
          paint: {
            'line-color':
              brandPreset === 'jamaicahub' ? palette.accent : palette.ringColor,
            'line-width': 2,
            'line-dasharray': [4, 3],
            'line-opacity': 0.78,
          },
        });
      }

      if (hasHeatmap && !map.getLayer('arch-heatmap-layer')) {
        map.addLayer({
          id: 'arch-heatmap-layer',
          type: 'heatmap',
          source: 'arch-heatmap',
          paint: {
            'heatmap-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              13,
              22,
              18,
              46,
            ],
            'heatmap-opacity': 0.65,
            'heatmap-color': [
              'interpolate',
              ['linear'],
              ['heatmap-density'],
              ...palette.heatmapStops.flat(),
            ],
          },
        });
      }

      if (!map.getLayer('arch-shadows-fill')) {
        map.addLayer({
          id: 'arch-shadows-fill',
          type: 'fill',
          source: 'arch-shadows',
          minzoom: 14,
          paint: {
            'fill-color': palette.shadowColor,
            'fill-opacity': 0.85,
          },
        });
      }

      if (!map.getLayer('arch-buildings-3d')) {
        map.addLayer({
          id: 'arch-buildings-3d',
          type: 'fill-extrusion',
          source: 'arch-buildings',
          minzoom: 14,
          paint: {
            'fill-extrusion-color': [
              'case',
              ['==', ['get', 'is_venue_footprint'], true],
              palette.buildingHighlight,
              palette.buildingBase,
            ],
            'fill-extrusion-height': [
              'case',
              ['>', ['coalesce', ['to-number', ['get', 'height_m']], 0], 0],
              ['to-number', ['get', 'height_m']],
              0.4,
            ],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': 0.96,
            'fill-extrusion-vertical-gradient': true,
          },
        });

        map.on('click', 'arch-buildings-3d', (e) => {
          const feat = e.features?.[0];
          if (!feat) return;
          const p = feat.properties ?? {};
          setSelectedBuilding({
            name:
              typeof p.name === 'string' && p.name.trim()
                ? p.name
                : 'Surrounding structure',
            fclass: String(p.fclass ?? 'building'),
            heightM: Number(p.height_m ?? 6),
            areaM2:
              p.area_m2 !== undefined && p.area_m2 !== null
                ? Number(p.area_m2)
                : null,
            isPrimary: Boolean(p.is_venue_footprint),
            heightNote: String(
              p.height_note ??
                'Estimated by building type from observed OSM footprint',
            ),
            license: String(p.license ?? 'ODbL 1.0'),
          });
        });

        map.on('mouseenter', 'arch-buildings-3d', () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'arch-buildings-3d', () => {
          map.getCanvas().style.cursor = '';
        });
      }

      if (!map.getLayer('arch-buildings-outline')) {
        map.addLayer({
          id: 'arch-buildings-outline',
          type: 'line',
          source: 'arch-buildings',
          minzoom: 14,
          paint: {
            'line-color': [
              'case',
              ['==', ['get', 'is_venue_footprint'], true],
              palette.accent,
              palette.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(17,17,17,0.12)',
            ],
            'line-width': [
              'case',
              ['==', ['get', 'is_venue_footprint'], true],
              2,
              0.75,
            ],
          },
        });
      }

      if (userCoords && !map.getLayer('arch-user-dot-halo')) {
        map.addLayer({
          id: 'arch-user-dot-halo',
          type: 'circle',
          source: 'arch-user-location',
          paint: {
            'circle-radius': 14,
            'circle-color': '#2563eb',
            'circle-opacity': 0.2,
          },
        });
        map.addLayer({
          id: 'arch-user-dot',
          type: 'circle',
          source: 'arch-user-location',
          paint: {
            'circle-radius': 6,
            'circle-color': '#2563eb',
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2.5,
          },
        });
      }

      // Visibility toggles
      const setVis = (id: string, visible: boolean) => {
        if (map.getLayer(id)) {
          map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
        }
      };
      setVis('arch-admin-boundaries-line', showAdminBoundaries);
      setVis('arch-buildings-3d', showBuildings);
      setVis('arch-buildings-outline', showBuildings);
      setVis('arch-shadows-fill', showBuildings && showShadows && is3D);
      setVis('arch-anchor-fill', showAnchor);
      setVis('arch-anchor-line', showAnchor);
      if (hasHeatmap)
        setVis('arch-heatmap-layer', showHeatmap || viewMode === 'heat');
    },
    [
      adminBoundaries,
      anchorLat,
      anchorLon,
      brandPreset,
      buildings,
      hasHeatmap,
      heatmapData,
      is3D,
      palette,
      showAdminBoundaries,
      showAnchor,
      showBuildings,
      showHeatmap,
      showShadows,
      userCoords,
      viewMode,
    ],
  );

  const syncDataLayersRef = useRef(syncDataLayers);
  useEffect(() => {
    syncDataLayersRef.current = syncDataLayers;
  }, [syncDataLayers]);

  // Rebuild basemap style ONLY when brand theme or street toggle changes.
  const styleAppliedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    if (!styleAppliedRef.current) {
      styleAppliedRef.current = true;
      syncDataLayersRef.current(map);
      return;
    }
    map.setStyle(createArchitecturalStyle(palette, showStreets));
    map.once('style.load', () => {
      syncDataLayersRef.current(map);
    });
  }, [mapReady, palette, showStreets]);

  // Update GeoJSON data sources and visibility toggles without wiping the basemap style.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    if (map.isStyleLoaded()) {
      syncDataLayers(map);
    } else {
      const onLoad = () => syncDataLayersRef.current(map);
      map.once('style.load', onLoad);
      return () => {
        map.off('style.load', onLoad);
      };
    }
  }, [mapReady, syncDataLayers]);

  // Smooth isometric flight when selected venue or 2D/3D mode changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    map.easeTo({
      center: [anchorLon, anchorLat],
      zoom: 17.2,
      pitch: is3D ? 56 : 0,
      bearing: is3D ? -32 : 0,
      duration: 900,
    });
  }, [mapReady, anchorLon, anchorLat, is3D]);

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 260 });
  };

  const handleRotate = (deltaDeg: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ bearing: map.getBearing() + deltaDeg, duration: 360 });
  };

  const handleSelectViewMode = (next: VenueViewMode) => {
    setViewMode(next);
    if (next === 'heat') setShowHeatmap(true);
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      pitch: next === 'isometric' ? 56 : 0,
      bearing: next === 'isometric' ? -32 : 0,
      duration: 600,
    });
  };

  const handleToggle3D = () => {
    handleSelectViewMode(is3D ? 'layout-2d' : 'isometric');
  };

  const handleResetView = () => {
    setViewMode('isometric');
    setSelectedBuilding(null);
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      center: [anchorLon, anchorLat],
      zoom: 17.2,
      pitch: 56,
      bearing: -32,
      duration: 700,
    });
  };

  const handleLocateMe = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: [number, number] = [
          pos.coords.longitude,
          pos.coords.latitude,
        ];
        setUserCoords(coords);
        setLocating(false);
        mapRef.current?.easeTo({ center: coords, zoom: 17.4, duration: 800 });
      },
      () => {
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleToggleFullscreen = async () => {
    const el = wrapperRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen API unavailable in this browser context.
    }
  };

  const embedSnippet = `<islegrid-map\n  venue-id="${selectedVenueId}"\n  theme="${brandPreset}"\n  view="isometric-3d"\n  accent="${palette.accent}"\n></islegrid-map>`;

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopiedEmbed(true);
      window.setTimeout(() => setCopiedEmbed(false), 2000);
    } catch {
      // Clipboard API unavailable.
    }
  };

  const floatingSurface = palette.isDark
    ? 'border-white/15 bg-black/82 text-white'
    : 'border-black/12 bg-white/90 text-neutral-900 shadow-sm';

  const floatingMuted = palette.isDark
    ? 'text-neutral-400'
    : 'text-neutral-500';

  const controlBtn = palette.isDark
    ? 'border-white/15 bg-black/82 text-white hover:bg-white hover:text-black'
    : 'border-black/12 bg-white/92 text-neutral-900 hover:bg-neutral-900 hover:text-white shadow-sm';

  return (
    <div
      ref={wrapperRef}
      className={`relative overflow-hidden border border-white/12 transition-colors ${
        isFullscreen ? 'h-screen w-screen' : 'h-[72vh] min-h-[560px] w-full'
      }`}
      style={{ backgroundColor: palette.canvasBg }}
    >
      {/* Interactive 3D MapLibre canvas */}
      <div
        ref={mapHostRef}
        className="h-full w-full"
        aria-label="Interactive isometric 3D venue map"
      />

      {mapError && (
        <div
          role="region"
          aria-label="2D venue location fallback"
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/92 p-6"
        >
          <div className="max-w-md border border-white/15 bg-black p-6 text-white">
            <p className="eyebrow text-neutral-400">
              2D location fallback · WebGL unavailable
            </p>
            <h3 className="mt-2 text-base font-medium">
              {activeVenue?.name ?? 'Selected venue'}
            </h3>
            <p className="mt-2 font-mono text-xs text-neutral-300">
              Anchor (EPSG:4326): {anchorLat.toFixed(5)}°N,{' '}
              {Math.abs(anchorLon).toFixed(5)}°W
            </p>
            <p className="mt-2 text-xs leading-relaxed text-neutral-400">
              {mapError}. Verified 2D coordinates and site metadata remain
              available below.
            </p>
          </div>
        </div>
      )}

      {/* Top-Left Minimal Floating Venue & Brand Bar */}
      <div className="pointer-events-none absolute left-4 right-16 top-4 z-10 flex flex-wrap items-center gap-2 sm:right-auto">
        <div
          className={`pointer-events-auto flex items-center gap-2.5 border px-3 py-2 backdrop-blur-md ${floatingSurface}`}
        >
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: palette.accent }}
          />
          <label htmlFor="iso-venue-select" className="sr-only">
            Select Jamaican venue
          </label>
          <select
            id="iso-venue-select"
            value={selectedVenueId}
            onChange={(e) => {
              setSelectedBuilding(null);
              onSelectVenue(e.target.value);
            }}
            className="max-w-[220px] bg-transparent pr-2 text-xs font-medium tracking-[-0.01em] focus:outline-none sm:max-w-[280px] sm:text-[13px]"
          >
            {groupVenues(venues).map((group) => (
              <optgroup
                key={group.label}
                label={group.label}
                className="bg-black text-white"
              >
                {group.venues.map((v) => (
                  <option
                    key={v.venue_id}
                    value={v.venue_id}
                    className="bg-black text-white"
                  >
                    {venueOptionLabel(v)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {layoutLoading && (
            <span className={`font-mono text-[10px] ${floatingMuted}`}>
              Loading…
            </span>
          )}
        </div>

        {/* Brand theme switcher pill */}
        <div
          role="group"
          aria-label="Brand theme preset"
          className={`pointer-events-auto hidden items-center border p-0.5 backdrop-blur-md md:flex ${floatingSurface}`}
        >
          {(
            [
              ['islegrid-light', 'ISLE GRID'],
              ['islegrid-dark', 'Dark'],
              ['jamaicahub', 'JamaicaHub'],
              ['custom', 'Custom'],
            ] as const
          ).map(([id, label]) => {
            const active = brandPreset === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onBrandPresetChange(id)}
                className="px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: palette.accent,
                        color: palette.accentText,
                      }
                    : undefined
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* 3-Mode View Switcher (3D Isometric / 2D Layout / Heat) */}
        <div
          role="tablist"
          aria-label="Venue map mode"
          className={`pointer-events-auto flex items-center border p-0.5 backdrop-blur-md ${floatingSurface}`}
        >
          {(
            [
              ['isometric', '3D Isometric'],
              ['layout-2d', '2D Layout'],
              ...(hasHeatmap ? ([['heat', 'Venue density']] as const) : []),
            ] as readonly (readonly [VenueViewMode, string])[]
          ).map(([id, label]) => {
            const active = viewMode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectViewMode(id)}
                className="px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: palette.accent,
                        color: palette.accentText,
                      }
                    : undefined
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setEmbedOpen((o) => !o);
            setLayersOpen(false);
          }}
          aria-expanded={embedOpen}
          className={`pointer-events-auto border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.12em] backdrop-blur-md transition-colors ${controlBtn}`}
        >
          Brand &amp; Embed
        </button>
      </div>

      {/* Top-Right Minimal Floating Controls */}
      <div className="absolute right-4 top-4 z-20 flex flex-col items-end gap-1.5">
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => handleZoom(0.75)}
            aria-label="Zoom in"
            title="Zoom in"
            className={`flex h-9 w-9 items-center justify-center border font-mono text-sm backdrop-blur-md transition-colors ${controlBtn}`}
          >
            +
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-0.75)}
            aria-label="Zoom out"
            title="Zoom out"
            className={`flex h-9 w-9 items-center justify-center border font-mono text-sm backdrop-blur-md transition-colors ${controlBtn}`}
          >
            −
          </button>
          <button
            type="button"
            onClick={handleToggle3D}
            aria-pressed={is3D}
            aria-label={
              is3D
                ? 'Switch to 2D top-down view'
                : 'Switch to 3D isometric view'
            }
            title="Toggle 3D isometric / 2D plan"
            className={`flex h-9 w-9 items-center justify-center border font-mono text-[10px] font-medium backdrop-blur-md transition-colors ${controlBtn}`}
          >
            {is3D ? '3D' : '2D'}
          </button>
          <button
            type="button"
            onClick={() => handleRotate(45)}
            aria-label="Rotate camera 45 degrees"
            title="Rotate 45°"
            className={`flex h-9 w-9 items-center justify-center border font-mono text-xs backdrop-blur-md transition-colors ${controlBtn}`}
          >
            ↻
          </button>
          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locating}
            aria-label="Show my location on map"
            title="Show my location (client-side only)"
            className={`flex h-9 w-9 items-center justify-center border font-mono text-xs backdrop-blur-md transition-colors disabled:opacity-50 ${controlBtn}`}
          >
            ◎
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset camera to venue"
            title="Reset isometric view"
            className={`flex h-9 w-9 items-center justify-center border font-mono text-xs backdrop-blur-md transition-colors ${controlBtn}`}
          >
            ⌖
          </button>
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className={`flex h-9 w-9 items-center justify-center border font-mono text-xs backdrop-blur-md transition-colors ${controlBtn}`}
          >
            {isFullscreen ? '⤢' : '⛶'}
          </button>
        </div>

        {/* Expandable Layers Button */}
        <button
          type="button"
          onClick={() => {
            setLayersOpen((o) => !o);
            setEmbedOpen(false);
          }}
          aria-expanded={layersOpen}
          className={`mt-1 border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.12em] backdrop-blur-md transition-colors ${controlBtn}`}
        >
          Layers {layersOpen ? '−' : '+'}
        </button>

        {/* Expandable Collapsible Layers Popover */}
        {layersOpen && (
          <div
            role="region"
            aria-label="Map layers"
            className={`mt-1 w-64 border p-4 backdrop-blur-xl ${floatingSurface}`}
          >
            {/* Group 1: Venue & Architecture */}
            <button
              type="button"
              aria-expanded={venueLayersExpanded}
              onClick={() => setVenueLayersExpanded((v) => !v)}
              className={`flex w-full items-center justify-between border-b pb-2 font-mono text-[10px] uppercase tracking-[0.14em] ${
                palette.isDark ? 'border-white/10' : 'border-black/10'
              } ${floatingMuted}`}
            >
              <span>Venue &amp; Architecture</span>
              <span>{venueLayersExpanded ? '−' : '+'}</span>
            </button>
            {venueLayersExpanded && (
              <div className="mt-2.5 space-y-2 text-xs">
                {[
                  {
                    label: '3D buildings (OSM)',
                    checked: showBuildings,
                    onChange: () => setShowBuildings((v) => !v),
                  },
                  {
                    label: 'Soft architectural shadows',
                    checked: showShadows,
                    onChange: () => setShowShadows((v) => !v),
                  },
                  {
                    label: 'Venue perimeter ring',
                    checked: showAnchor,
                    onChange: () => setShowAnchor((v) => !v),
                  },
                  ...(hasHeatmap
                    ? [
                        {
                          label: 'Venue density (H3 res 8)',
                          checked: showHeatmap || viewMode === 'heat',
                          onChange: () => setShowHeatmap((v) => !v),
                        },
                      ]
                    : []),
                ].map((item) => (
                  <label
                    key={item.label}
                    className="flex cursor-pointer items-center justify-between gap-2"
                  >
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={item.onChange}
                      className="h-3.5 w-3.5 accent-neutral-900"
                    />
                  </label>
                ))}
              </div>
            )}

            {/* Group 2: Geographic Context & Admin Boundaries */}
            <button
              type="button"
              aria-expanded={contextLayersExpanded}
              onClick={() => setContextLayersExpanded((v) => !v)}
              className={`mt-4 flex w-full items-center justify-between border-b pb-2 font-mono text-[10px] uppercase tracking-[0.14em] ${
                palette.isDark ? 'border-white/10' : 'border-black/10'
              } ${floatingMuted}`}
            >
              <span>Context &amp; Boundaries</span>
              <span>{contextLayersExpanded ? '−' : '+'}</span>
            </button>
            {contextLayersExpanded && (
              <div className="mt-2.5 space-y-2 text-xs">
                {[
                  {
                    label: 'Surrounding streets (OSM)',
                    checked: showStreets,
                    onChange: () => setShowStreets((v) => !v),
                  },
                  {
                    label: 'Admin boundaries (1:10m)',
                    checked: showAdminBoundaries,
                    onChange: () => setShowAdminBoundaries((v) => !v),
                  },
                ].map((item) => (
                  <label
                    key={item.label}
                    className="flex cursor-pointer items-center justify-between gap-2"
                  >
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={item.onChange}
                      className="h-3.5 w-3.5 accent-neutral-900"
                    />
                  </label>
                ))}
              </div>
            )}

            <p
              className={`mt-3 border-t pt-2.5 text-[11px] ${floatingMuted} ${palette.isDark ? 'border-white/10' : 'border-black/10'}`}
            >
              {buildings.length} observed footprints in 250 m radius.
            </p>
          </div>
        )}
      </div>

      {/* Expandable Brand & Embed Popover */}
      {embedOpen && (
        <div
          role="region"
          aria-label="Brand and embed configuration"
          className={`absolute left-4 top-16 z-20 w-[calc(100%-2rem)] max-w-sm border p-4 backdrop-blur-xl ${floatingSurface}`}
        >
          <div className="flex items-center justify-between border-b pb-2.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em]">
              White-label &amp; Embed
            </p>
            <button
              type="button"
              onClick={() => setEmbedOpen(false)}
              aria-label="Close brand and embed panel"
              className="font-mono text-xs opacity-60 hover:opacity-100"
            >
              ×
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1.5 md:hidden">
            {(
              [
                ['islegrid-light', 'ISLE GRID'],
                ['islegrid-dark', 'Dark'],
                ['jamaicahub', 'JamaicaHub'],
                ['custom', 'Custom'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onBrandPresetChange(id)}
                className="border px-2 py-1 font-mono text-[10px] uppercase"
                style={
                  brandPreset === id
                    ? {
                        backgroundColor: palette.accent,
                        color: palette.accentText,
                      }
                    : undefined
                }
              >
                {label}
              </button>
            ))}
          </div>

          {brandPreset === 'custom' && (
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <label className="block">
                <span
                  className={`block font-mono text-[10px] ${floatingMuted}`}
                >
                  Client brand
                </span>
                <input
                  type="text"
                  value={customBrandName}
                  onChange={(e) => onCustomBrandNameChange(e.target.value)}
                  className="mt-1 w-full border border-current/20 bg-transparent px-2 py-1 text-xs focus:outline-none"
                />
              </label>
              <label className="block">
                <span
                  className={`block font-mono text-[10px] ${floatingMuted}`}
                >
                  Accent color
                </span>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={customAccent}
                    onChange={(e) => onCustomAccentChange(e.target.value)}
                    className="h-7 w-9 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px]">{customAccent}</span>
                </div>
              </label>
            </div>
          )}

          <div className="mt-3">
            <div className="flex items-center justify-between">
              <span
                className={`font-mono text-[10px] uppercase ${floatingMuted}`}
              >
                Embed snippet
              </span>
              <button
                type="button"
                onClick={() => void handleCopyEmbed()}
                className="font-mono text-[10px] uppercase underline underline-offset-4"
              >
                {copiedEmbed ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre
              className={`mt-1.5 overflow-x-auto border p-2.5 font-mono text-[11px] leading-relaxed ${
                palette.isDark
                  ? 'border-white/10 bg-white/[0.04]'
                  : 'border-black/10 bg-black/[0.04]'
              }`}
            >
              <code>{embedSnippet}</code>
            </pre>
          </div>
        </div>
      )}

      {/* Selected Building Inspector Card */}
      {selectedBuilding && (
        <div
          role="region"
          aria-label="Selected building details"
          className={`absolute bottom-14 right-4 z-10 w-72 border p-4 backdrop-blur-xl ${floatingSurface}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span
                className="inline-block px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em]"
                style={{
                  backgroundColor: palette.accent,
                  color: palette.accentText,
                }}
              >
                {selectedBuilding.isPrimary
                  ? 'Venue footprint'
                  : selectedBuilding.fclass}
              </span>
              <h3 className="mt-1.5 text-sm font-medium">
                {selectedBuilding.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBuilding(null)}
              aria-label="Close building details"
              className="font-mono text-xs opacity-60 hover:opacity-100"
            >
              ×
            </button>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-current/10 pt-2.5 font-mono text-[11px]">
            <div>
              <dt className={`text-[9px] uppercase ${floatingMuted}`}>
                Est. height
              </dt>
              <dd>{selectedBuilding.heightM.toFixed(1)} m (estimated)</dd>
            </div>
            <div>
              <dt className={`text-[9px] uppercase ${floatingMuted}`}>
                Footprint area
              </dt>
              <dd>
                {selectedBuilding.areaM2 !== null
                  ? `${Math.round(selectedBuilding.areaM2).toLocaleString()} m²`
                  : '—'}
              </dd>
            </div>
          </dl>
          <p className={`mt-2 text-[11px] leading-snug ${floatingMuted}`}>
            {selectedBuilding.heightNote} · {selectedBuilding.license}
          </p>
        </div>
      )}

      {/* Bottom-Left Subtle Brand + Attribution & Height Disclosure Pill */}
      <div className="absolute bottom-4 left-4 right-4 z-10 flex flex-wrap items-end justify-between gap-2 pointer-events-none">
        <div
          className={`pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1 border px-3 py-1.5 text-[11px] backdrop-blur-md ${floatingSurface}`}
        >
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.14em]">
            {brandPreset === 'custom'
              ? customBrandName || 'Custom Client'
              : brandPreset === 'jamaicahub'
                ? 'JamaicaHub × ISLE GRID'
                : 'ISLE GRID'}
          </span>
          <span className={`hidden sm:inline ${floatingMuted}`}>·</span>
          <span className={floatingMuted}>
            Observed OSM footprints (ODbL 1.0) · Heights estimated
          </span>
          <button
            type="button"
            onClick={() => setDetailsOpen((o) => !o)}
            aria-expanded={detailsOpen}
            className="font-mono text-[10px] uppercase underline underline-offset-4"
          >
            {detailsOpen ? 'Hide info' : 'Provenance'}
          </button>
        </div>

        <div
          className={`pointer-events-auto hidden border px-2.5 py-1 font-mono text-[10px] tabular-nums backdrop-blur-md sm:block ${floatingSurface} ${floatingMuted}`}
        >
          {anchorLat.toFixed(5)}°N, {Math.abs(anchorLon).toFixed(5)}°W ·
          EPSG:4326
        </div>
      </div>

      {/* Progressive-disclosure provenance popover */}
      {detailsOpen && layout && (
        <div
          role="region"
          aria-label="Provenance and height methodology"
          className={`absolute bottom-14 left-4 z-20 max-w-md border p-4 text-xs backdrop-blur-xl ${floatingSurface}`}
        >
          <div className="flex items-center justify-between border-b border-current/10 pb-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
              Provenance &amp; Disclosure
            </span>
            <button
              type="button"
              onClick={() => setDetailsOpen(false)}
              aria-label="Close provenance panel"
              className="font-mono text-xs opacity-60 hover:opacity-100"
            >
              ×
            </button>
          </div>
          <dl className="mt-2.5 space-y-1.5 text-[11px]">
            <div>
              <dt className={`inline font-mono ${floatingMuted}`}>Source: </dt>
              <dd className="inline">{layout.attribution.source}</dd>
            </div>
            <div>
              <dt className={`inline font-mono ${floatingMuted}`}>License: </dt>
              <dd className="inline">{layout.attribution.license}</dd>
            </div>
            <div>
              <dt className={`inline font-mono ${floatingMuted}`}>
                Height model:{' '}
              </dt>
              <dd className="inline">
                Estimated by building type (no measured heights in OSM source).
              </dd>
            </div>
            <div>
              <dt className={`inline font-mono ${floatingMuted}`}>Version: </dt>
              <dd className="inline font-mono">{layout.layout_version}</dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
