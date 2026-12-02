import type { GeoPosition, VenueThemePreset } from '@islegrid/sdk';

export interface LocalMeterPoint {
  /** Metres east of the venue origin. */
  x: number;
  /** Metres south of the venue origin (Three.js +Z = south, -Z = north). */
  z: number;
}

export interface VenueThemePalette {
  id: VenueThemePreset;
  label: string;
  background: string;
  gridPrimary: string;
  gridSecondary: string;
  boundary: string;
  footprint: string;
  footprintEdge: string;
  parking: string;
  zoneColors: {
    stage: string;
    general_admission: string;
    vip: string;
    bar: string;
    hospitality: string;
    backstage: string;
    courtyard: string;
    other: string;
  };
  markers: {
    entrance: string;
    bathroom: string;
    emergencyExit: string;
    accessibility: string;
  };
  densityLow: string;
  densityMid: string;
  densityHigh: string;
  accentHex: string;
}

const METRES_PER_DEG_LAT = 111_132.92;

/**
 * Projects a WGS84 [longitude, latitude] coordinate into local tangent-plane
 * metres centered on `origin`, using Three.js right-handed coordinates
 * (+X = east, +Y = up, +Z = south / -Z = north).
 */
export function wgs84ToLocalMeters(
  point: GeoPosition,
  origin: { longitude: number; latitude: number },
): LocalMeterPoint {
  const latRad = (origin.latitude * Math.PI) / 180;
  const metresPerDegLon = 111_319.49 * Math.cos(latRad);
  const x = (point[0] - origin.longitude) * metresPerDegLon;
  const north = (point[1] - origin.latitude) * METRES_PER_DEG_LAT;
  return { x, z: -north };
}

/** Inverse of `wgs84ToLocalMeters` for projecting local metres back to WGS84. */
export function localMetersToWgs84(
  local: LocalMeterPoint,
  origin: { longitude: number; latitude: number },
): GeoPosition {
  const latRad = (origin.latitude * Math.PI) / 180;
  const metresPerDegLon = 111_319.49 * Math.cos(latRad);
  const lon = origin.longitude + local.x / metresPerDegLon;
  const lat = origin.latitude + -local.z / METRES_PER_DEG_LAT;
  return [Number(lon.toFixed(6)), Number(lat.toFixed(6))];
}

/** Lazy client-only loader for Three.js, OrbitControls and GLTFLoader. */
export async function loadThreeModules() {
  const [THREE, { OrbitControls }, { GLTFLoader }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/controls/OrbitControls.js'),
    import('three/examples/jsm/loaders/GLTFLoader.js'),
  ]);
  return { THREE, OrbitControls, GLTFLoader };
}

/** Safely detects WebGL support in the browser for automatic 2D SVG fallback. */
export function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ??
      canvas.getContext('webgl') ??
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export function getVenueThemePalette(
  preset: VenueThemePreset = 'islegrid',
): VenueThemePalette {
  if (preset === 'jamaicahub') {
    return {
      id: 'jamaicahub',
      label: 'JamaicaHub',
      background: '#0b0c10',
      gridPrimary: '#24302c',
      gridSecondary: '#161b1d',
      boundary: '#22c55e',
      footprint: '#27272a',
      footprintEdge: '#f472b6',
      parking: '#1f2937',
      zoneColors: {
        stage: '#ec4899',
        general_admission: '#3f3f46',
        vip: '#db2777',
        bar: '#10b981',
        hospitality: '#059669',
        backstage: '#27272a',
        courtyard: '#18181b',
        other: '#52525b',
      },
      markers: {
        entrance: '#22c55e',
        bathroom: '#38bdf8',
        emergencyExit: '#ef4444',
        accessibility: '#f472b6',
      },
      densityLow: '#16a34a',
      densityMid: '#f59e0b',
      densityHigh: '#ec4899',
      accentHex: '#ec4899',
    };
  }

  return {
    id: 'islegrid',
    label: 'ISLE GRID Monochrome',
    background: '#050505',
    gridPrimary: '#262626',
    gridSecondary: '#141414',
    boundary: '#a3a3a3',
    footprint: '#262626',
    footprintEdge: '#e5e5e5',
    parking: '#171717',
    zoneColors: {
      stage: '#f5f5f5',
      general_admission: '#404040',
      vip: '#a3a3a3',
      bar: '#525252',
      hospitality: '#737373',
      backstage: '#262626',
      courtyard: '#1f1f1f',
      other: '#525252',
    },
    markers: {
      entrance: '#ffffff',
      bathroom: '#38bdf8',
      emergencyExit: '#ef4444',
      accessibility: '#22c55e',
    },
    densityLow: '#525252',
    densityMid: '#f59e0b',
    densityHigh: '#ef4444',
    accentHex: '#ffffff',
  };
}
