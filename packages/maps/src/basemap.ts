import type { StyleSpecification } from 'maplibre-gl';

/**
 * Generates a lightweight GeoJSON graticule (5° grid across the Caribbean)
 * so the monochrome basemap reads like a scientific cartographic instrument
 * with zero external tile requests.
 */
function buildCaribbeanGraticule() {
  const features: Array<{
    type: 'Feature';
    properties: { axis: 'lon' | 'lat'; label: string };
    geometry: { type: 'LineString'; coordinates: [number, number][] };
  }> = [];

  for (let lon = -90; lon <= -55; lon += 5) {
    features.push({
      type: 'Feature',
      properties: { axis: 'lon', label: `${Math.abs(lon)}°W` },
      geometry: {
        type: 'LineString',
        coordinates: [
          [lon, 6],
          [lon, 30],
        ],
      },
    });
  }
  for (let lat = 10; lat <= 28; lat += 4) {
    features.push({
      type: 'Feature',
      properties: { axis: 'lat', label: `${lat}°N` },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-90, lat],
          [-55, lat],
        ],
      },
    });
  }
  return { type: 'FeatureCollection' as const, features };
}

/**
 * Builds a restrained monochrome MapLibre GL style backed by licensed
 * observed boundary GeoJSON. Makes zero third-party network or tile requests.
 */
export function createMonochromeStyle(
  boundariesGeoJson: GeoJSON.FeatureCollection,
): StyleSpecification {
  return {
    version: 8,
    name: 'ISLE GRID Monochrome',
    sources: {
      graticule: {
        type: 'geojson',
        data: buildCaribbeanGraticule(),
      },
      'caribbean-boundaries': {
        type: 'geojson',
        data: boundariesGeoJson,
      },
    },
    layers: [
      {
        id: 'ocean-bg',
        type: 'background',
        paint: {
          'background-color': '#050505',
        },
      },
      {
        id: 'graticule-lines',
        type: 'line',
        source: 'graticule',
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.06)',
          'line-width': 1,
        },
      },
      {
        id: 'land-fill',
        type: 'fill',
        source: 'caribbean-boundaries',
        paint: {
          'fill-color': '#141414',
          'fill-opacity': 1,
        },
      },
      {
        id: 'land-outline',
        type: 'line',
        source: 'caribbean-boundaries',
        paint: {
          'line-color': '#383838',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 9, 1.3],
        },
      },
    ],
  };
}
