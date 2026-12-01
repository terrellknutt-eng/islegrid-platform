import type {
  GeoPolygon,
  GeoPosition,
  VenueLayoutInput,
  VenueThemePreset,
} from '@islegrid/sdk';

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

/** Inverse of `wgs84ToLocalMeters` for constructing WGS84 demo polygons from metres. */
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

function rectPolygonMeters(
  origin: { longitude: number; latitude: number },
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): GeoPolygon {
  const ring: GeoPosition[] = [
    localMetersToWgs84({ x: minX, z: minZ }, origin),
    localMetersToWgs84({ x: maxX, z: minZ }, origin),
    localMetersToWgs84({ x: maxX, z: maxZ }, origin),
    localMetersToWgs84({ x: minX, z: maxZ }, origin),
    localMetersToWgs84({ x: minX, z: minZ }, origin),
  ];
  return { type: 'Polygon', coordinates: [ring] };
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

const DEMO_ORIGIN = { longitude: -76.788, latitude: 17.964 };

/**
 * Fictional demonstration venue generated with procedural geometry.
 * Strictly labeled fictional & synthetic; never for real navigation or emergency use.
 */
export const FICTIONAL_DEMO_VENUE: VenueLayoutInput = {
  venueId: 'SYN-JM-DEMO-001',
  name: 'Harbour View Pavilion (Fictional Demo)',
  dataKind: 'synthetic',
  isFictional: true,
  fictionalDisclaimer:
    'FICTIONAL DEMONSTRATION VENUE — Procedurally generated geometry for testing 3D/2D venue rendering. Not a real building, not an approved safety plan, and not for navigation.',
  source: 'ISLE GRID Procedural 3D Venue Generator (Step 16)',
  license: 'Internal demonstration fixture',
  updatedAt: '2026-12-01T00:00:00Z',
  operatorApproval: {
    approved: false,
    safetyNote:
      'Unapproved fictional layout. Real navigation, capacities, and emergency exits MUST use verified, operator-approved venue plans.',
  },
  location: {
    longitude: DEMO_ORIGIN.longitude,
    latitude: DEMO_ORIGIN.latitude,
    elevationM: 4,
    bearingDeg: 0,
    countryIso: 'JM',
    parish: 'Kingston',
    addressLabel: 'Fictional Waterfront Demonstration Site, Kingston',
  },
  boundary: rectPolygonMeters(DEMO_ORIGIN, -65, 65, -48, 52),
  buildingFootprint: {
    polygon: rectPolygonMeters(DEMO_ORIGIN, -38, 38, -28, 22),
    heightM: 11,
    levels: 2,
    baseElevationM: 0,
    label: 'Main Pavilion Shell (Procedural)',
  },
  modelUrl: null,
  zones: [
    {
      id: 'zone-stage',
      name: 'Main Stage Deck',
      kind: 'stage',
      polygon: rectPolygonMeters(DEMO_ORIGIN, -18, 18, -25, -13),
      heightM: 2.4,
      floorElevationM: 0,
      capacityEstimate: null,
      description: 'Elevated procedural performance deck at north end.',
    },
    {
      id: 'zone-ga',
      name: 'General Admission Courtyard',
      kind: 'general_admission',
      polygon: rectPolygonMeters(DEMO_ORIGIN, -26, 26, -11, 14),
      heightM: 0.4,
      floorElevationM: 0,
      capacityEstimate: null,
      description: 'Open-air central floor facing the main stage.',
    },
    {
      id: 'zone-vip',
      name: 'VIP Mezzanine Terrace',
      kind: 'vip',
      polygon: rectPolygonMeters(DEMO_ORIGIN, 18, 35, -10, 14),
      heightM: 4.5,
      floorElevationM: 3.6,
      capacityEstimate: null,
      description: 'Upper-level raised terrace along the east wing.',
    },
    {
      id: 'zone-bar',
      name: 'West Bar Promenade',
      kind: 'bar',
      polygon: rectPolygonMeters(DEMO_ORIGIN, -35, -27, -10, 14),
      heightM: 3.2,
      floorElevationM: 0,
      capacityEstimate: null,
      description: 'Covered beverage service counter on the west flank.',
    },
    {
      id: 'zone-backstage',
      name: 'Backstage & Production Compound',
      kind: 'backstage',
      polygon: rectPolygonMeters(DEMO_ORIGIN, -26, 26, -28, -25),
      heightM: 3.6,
      floorElevationM: 0,
      capacityEstimate: null,
      description: 'Restricted artist and technical crew staging area.',
    },
  ],
  entrances: [
    {
      id: 'gate-main',
      name: 'Main Gate A (South Plaza)',
      coordinates: localMetersToWgs84({ x: 0, z: 22 }, DEMO_ORIGIN),
      gateCode: 'GATE-A',
      role: 'main',
      laneCount: 6,
      accessible: true,
      description: 'Primary ticketed entry plaza with step-free lanes.',
    },
    {
      id: 'gate-vip',
      name: 'VIP Entry B (East)',
      coordinates: localMetersToWgs84({ x: 38, z: 6 }, DEMO_ORIGIN),
      gateCode: 'GATE-B',
      role: 'vip',
      laneCount: 2,
      accessible: true,
      description: 'Dedicated east wing access to VIP mezzanine.',
    },
    {
      id: 'gate-service',
      name: 'Production Gate C (North)',
      coordinates: localMetersToWgs84({ x: -24, z: -28 }, DEMO_ORIGIN),
      gateCode: 'GATE-C',
      role: 'service',
      laneCount: 1,
      accessible: false,
      description: 'Crew and equipment load-in gate (non-public).',
    },
  ],
  bathrooms: [
    {
      id: 'wc-west',
      name: 'West Concourse Restrooms',
      coordinates: localMetersToWgs84({ x: -34, z: 18 }, DEMO_ORIGIN),
      accessible: true,
      stallCount: 12,
      level: 1,
      description: 'Ground-level bank including 2 step-free stalls.',
    },
    {
      id: 'wc-east',
      name: 'East Concourse Restrooms',
      coordinates: localMetersToWgs84({ x: 34, z: 18 }, DEMO_ORIGIN),
      accessible: true,
      stallCount: 10,
      level: 1,
      description: 'Ground-level bank near VIP stair & ramp.',
    },
    {
      id: 'wc-vip',
      name: 'VIP Terrace Restrooms',
      coordinates: localMetersToWgs84({ x: 32, z: -6 }, DEMO_ORIGIN),
      accessible: false,
      stallCount: 4,
      level: 2,
      description: 'Upper terrace facilities.',
    },
  ],
  parking: [
    {
      id: 'park-south',
      name: 'South General Parking Lot',
      coordinates: localMetersToWgs84({ x: -16, z: 39 }, DEMO_ORIGIN),
      polygon: rectPolygonMeters(DEMO_ORIGIN, -54, 18, 30, 48),
      spaces: null,
      accessibleSpaces: null,
      surface: 'Paved (fictional demo)',
      distanceM: 35,
      description: 'Fictional surface lot south of Main Gate A.',
    },
    {
      id: 'park-accessible',
      name: 'Accessible Drop-Off & Permit Bay',
      coordinates: localMetersToWgs84({ x: 34, z: 36 }, DEMO_ORIGIN),
      polygon: rectPolygonMeters(DEMO_ORIGIN, 22, 52, 28, 44),
      spaces: null,
      accessibleSpaces: null,
      surface: 'Level tarmac (fictional demo)',
      distanceM: 22,
      description: 'Step-free drop-off bay adjacent to south plaza.',
    },
  ],
  emergencyExits: [
    {
      id: 'exit-nw',
      name: 'Emergency Exit NW-1',
      coordinates: localMetersToWgs84({ x: -38, z: -18 }, DEMO_ORIGIN),
      exitCode: 'EX-NW1',
      widthM: 3.6,
      assemblyPoint: 'West Assembly Lawn (Fictional)',
      operatorApproved: false,
      description: 'Illustrative exit marker — requires operator approval.',
    },
    {
      id: 'exit-ne',
      name: 'Emergency Exit NE-2',
      coordinates: localMetersToWgs84({ x: 38, z: -18 }, DEMO_ORIGIN),
      exitCode: 'EX-NE2',
      widthM: 3.6,
      assemblyPoint: 'East Assembly Promenade (Fictional)',
      operatorApproved: false,
      description: 'Illustrative exit marker — requires operator approval.',
    },
    {
      id: 'exit-sw',
      name: 'Emergency Exit SW-3',
      coordinates: localMetersToWgs84({ x: -38, z: 16 }, DEMO_ORIGIN),
      exitCode: 'EX-SW3',
      widthM: 4.0,
      assemblyPoint: 'South-West Plaza (Fictional)',
      operatorApproved: false,
      description: 'Illustrative exit marker — requires operator approval.',
    },
    {
      id: 'exit-se',
      name: 'Emergency Exit SE-4',
      coordinates: localMetersToWgs84({ x: 38, z: 16 }, DEMO_ORIGIN),
      exitCode: 'EX-SE4',
      widthM: 4.0,
      assemblyPoint: 'South-East Plaza (Fictional)',
      operatorApproved: false,
      description: 'Illustrative exit marker — requires operator approval.',
    },
  ],
  accessibility: [
    {
      id: 'acc-ramp',
      name: 'South-East Step-Free Ramp',
      kind: 'ramp',
      coordinates: localMetersToWgs84({ x: 18, z: 20 }, DEMO_ORIGIN),
      description: '1:12 gradient ramp connecting drop-off bay to courtyard.',
    },
    {
      id: 'acc-viewing',
      name: 'Elevated Accessible Viewing Deck',
      kind: 'viewing_platform',
      coordinates: localMetersToWgs84({ x: -16, z: 6 }, DEMO_ORIGIN),
      description: 'Raised sightline platform with companion seating.',
    },
    {
      id: 'acc-dropoff',
      name: 'Accessible Drop-Off Point',
      kind: 'dropoff',
      coordinates: localMetersToWgs84({ x: 24, z: 28 }, DEMO_ORIGIN),
      description: 'Curb-free passenger drop-off outside Main Gate A.',
    },
  ],
  crowdDensity: {
    dataKind: 'synthetic',
    unit: 'relative_index',
    timestamp: '2026-12-01T02:00:00Z',
    methodologyNote:
      'SYNTHETIC aggregated density cells (0–100 relative index) for UI demonstration only. Not observed attendance or personal movement.',
    cells: [
      {
        id: 'cd-1',
        coordinates: localMetersToWgs84({ x: -10, z: -6 }, DEMO_ORIGIN),
        widthM: 12,
        depthM: 10,
        density: 84,
        label: 'Front-left stage apron (synthetic)',
      },
      {
        id: 'cd-2',
        coordinates: localMetersToWgs84({ x: 4, z: -6 }, DEMO_ORIGIN),
        widthM: 12,
        depthM: 10,
        density: 92,
        label: 'Front-center stage apron (synthetic)',
      },
      {
        id: 'cd-3',
        coordinates: localMetersToWgs84({ x: -10, z: 5 }, DEMO_ORIGIN),
        widthM: 12,
        depthM: 10,
        density: 58,
        label: 'Mid-courtyard west (synthetic)',
      },
      {
        id: 'cd-4',
        coordinates: localMetersToWgs84({ x: 4, z: 5 }, DEMO_ORIGIN),
        widthM: 12,
        depthM: 10,
        density: 64,
        label: 'Mid-courtyard center (synthetic)',
      },
      {
        id: 'cd-5',
        coordinates: localMetersToWgs84({ x: 26, z: 2 }, DEMO_ORIGIN),
        widthM: 12,
        depthM: 14,
        density: 46,
        label: 'VIP mezzanine (synthetic)',
      },
      {
        id: 'cd-6',
        coordinates: localMetersToWgs84({ x: -31, z: 2 }, DEMO_ORIGIN),
        widthM: 7,
        depthM: 14,
        density: 71,
        label: 'West bar queue zone (synthetic)',
      },
    ],
  },
};
