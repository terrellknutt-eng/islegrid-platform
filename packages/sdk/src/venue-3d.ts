import type { DataKind } from './index';

export type VenueThemePreset = 'islegrid' | 'jamaicahub';

export type VenueViewerMode = '3d' | '2d' | 'map';

export type VenueLayerKey =
  | 'footprint'
  | 'zones'
  | 'entrances'
  | 'bathrooms'
  | 'parking'
  | 'emergencyExits'
  | 'accessibility'
  | 'crowdDensity';

export const VENUE_LAYER_KEYS: readonly VenueLayerKey[] = [
  'footprint',
  'zones',
  'entrances',
  'bathrooms',
  'parking',
  'emergencyExits',
  'accessibility',
  'crowdDensity',
] as const;

/** WGS84 [longitude, latitude] coordinate pair (EPSG:4326). */
export type GeoPosition = readonly [number, number];

export interface GeoPolygon {
  type: 'Polygon';
  coordinates: readonly (readonly GeoPosition[])[];
}

export interface VenueGeoLocation {
  /** Longitude in decimal degrees (EPSG:4326). */
  longitude: number;
  /** Latitude in decimal degrees (EPSG:4326). */
  latitude: number;
  /** Optional site base elevation in metres above sea level. */
  elevationM?: number;
  /** Optional clockwise rotation of the venue plan in degrees from true north. */
  bearingDeg?: number;
  /** ISO-3166-1 alpha-2 country code (e.g. "JM"). */
  countryIso: string;
  parish?: string;
  addressLabel?: string;
}

export interface VenueOperatorApproval {
  /**
   * Safety-critical layouts (real navigation and emergency exits) MUST only be
   * marked approved when backed by verified, operator-approved venue plans.
   */
  approved: boolean;
  approvedBy?: string;
  approvedAt?: string;
  planReference?: string;
  safetyNote: string;
}

export interface VenueBuildingFootprint {
  polygon: GeoPolygon;
  heightM: number;
  levels?: number;
  baseElevationM?: number;
  label?: string;
}

export type VenueZoneKind =
  | 'stage'
  | 'general_admission'
  | 'vip'
  | 'bar'
  | 'hospitality'
  | 'backstage'
  | 'courtyard'
  | 'other';

export interface VenueZone {
  id: string;
  name: string;
  kind: VenueZoneKind;
  polygon: GeoPolygon;
  heightM: number;
  floorElevationM?: number;
  capacityEstimate?: number | null;
  description?: string;
  color?: string;
}

export interface VenueEntrance {
  id: string;
  name: string;
  coordinates: GeoPosition;
  gateCode?: string;
  role: 'main' | 'vip' | 'service' | 'accessible' | 'general';
  laneCount?: number;
  accessible?: boolean;
  description?: string;
}

export interface VenueBathroom {
  id: string;
  name: string;
  coordinates: GeoPosition;
  accessible: boolean;
  stallCount?: number;
  level?: number;
  description?: string;
}

export interface VenueParkingArea {
  id: string;
  name: string;
  coordinates: GeoPosition;
  polygon?: GeoPolygon;
  spaces?: number | null;
  accessibleSpaces?: number | null;
  surface?: string;
  distanceM?: number;
  description?: string;
}

export interface VenueEmergencyExit {
  id: string;
  name: string;
  coordinates: GeoPosition;
  exitCode: string;
  widthM?: number;
  assemblyPoint?: string;
  operatorApproved: boolean;
  description?: string;
}

export type VenueAccessibilityKind =
  | 'ramp'
  | 'viewing_platform'
  | 'step_free_route'
  | 'dropoff'
  | 'sensory_zone'
  | 'elevator';

export interface VenueAccessibilityFeature {
  id: string;
  name: string;
  kind: VenueAccessibilityKind;
  coordinates: GeoPosition;
  path?: readonly GeoPosition[];
  description?: string;
}

export interface VenueCrowdDensityCell {
  id: string;
  coordinates: GeoPosition;
  widthM: number;
  depthM: number;
  /** Aggregated density value (never individual or personal traces). */
  density: number;
  label?: string;
}

export interface VenueCrowdDensityLayer {
  /** Crowd density overlays must be explicitly estimated or synthetic. */
  dataKind: Exclude<DataKind, 'observed'>;
  unit: 'persons_per_100m2' | 'relative_index';
  timestamp?: string;
  methodologyNote: string;
  cells: readonly VenueCrowdDensityCell[];
}

export interface VenueLayoutInput {
  venueId: string;
  name: string;
  dataKind: DataKind;
  /** True when the venue geometry is procedural/fictional for demonstration. */
  isFictional: boolean;
  fictionalDisclaimer?: string;
  source: string;
  license: string;
  updatedAt: string;
  operatorApproval: VenueOperatorApproval;
  location: VenueGeoLocation;
  boundary: GeoPolygon;
  buildingFootprint: VenueBuildingFootprint;
  /** Optional external GLB/glTF 3D model URL. Falls back to procedural geometry. */
  modelUrl?: string | null;
  zones: readonly VenueZone[];
  entrances: readonly VenueEntrance[];
  bathrooms: readonly VenueBathroom[];
  parking: readonly VenueParkingArea[];
  emergencyExits: readonly VenueEmergencyExit[];
  accessibility: readonly VenueAccessibilityFeature[];
  crowdDensity?: VenueCrowdDensityLayer | null;
}

export interface VenueInfoPoint {
  id: string;
  layer: VenueLayerKey;
  title: string;
  subtitle: string;
  coordinates?: GeoPosition;
  details: ReadonlyArray<{ label: string; value: string }>;
  safetyWarning?: string;
}

export interface VenueValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

function isValidLongitude(lon: number): boolean {
  return Number.isFinite(lon) && lon >= -180 && lon <= 180;
}

function isValidLatitude(lat: number): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

function isValidPolygon(polygon: GeoPolygon | undefined): boolean {
  if (
    !polygon ||
    polygon.type !== 'Polygon' ||
    polygon.coordinates.length === 0
  ) {
    return false;
  }
  const outer = polygon.coordinates[0];
  if (!outer || outer.length < 4) return false;
  return outer.every(
    (pos) =>
      Array.isArray(pos) &&
      pos.length >= 2 &&
      isValidLongitude(pos[0]) &&
      isValidLatitude(pos[1]),
  );
}

/**
 * Validates a VenueLayoutInput contract before rendering or publishing.
 * Enforces coordinate bounds, provenance rules, and safety-critical exit warnings.
 */
export function validateVenueLayoutInput(
  input: VenueLayoutInput,
): VenueValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input.venueId.trim()) errors.push('venueId is required.');
  if (!input.name.trim()) errors.push('name is required.');
  if (!isValidLongitude(input.location.longitude)) {
    errors.push('location.longitude must be between -180 and 180.');
  }
  if (!isValidLatitude(input.location.latitude)) {
    errors.push('location.latitude must be between -90 and 90.');
  }
  if (!isValidPolygon(input.boundary)) {
    errors.push('boundary must be a valid WGS84 GeoJSON Polygon.');
  }
  if (!isValidPolygon(input.buildingFootprint.polygon)) {
    errors.push(
      'buildingFootprint.polygon must be a valid WGS84 GeoJSON Polygon.',
    );
  }
  if (input.buildingFootprint.heightM <= 0) {
    errors.push('buildingFootprint.heightM must be greater than 0.');
  }

  if (input.isFictional && input.dataKind !== 'synthetic') {
    errors.push('Fictional venues must declare dataKind="synthetic".');
  }
  if (input.isFictional && input.operatorApproval.approved) {
    errors.push(
      'Fictional venues cannot be marked operatorApproval.approved=true.',
    );
  }

  if (!input.operatorApproval.approved) {
    warnings.push(
      'Venue plan is not operator-approved: emergency exits and routing must not be used for real navigation.',
    );
  }
  const unapprovedExits = input.emergencyExits.filter(
    (e) => !e.operatorApproved,
  );
  if (input.operatorApproval.approved && unapprovedExits.length > 0) {
    warnings.push(
      `${unapprovedExits.length} emergency exit(s) lack individual operator approval.`,
    );
  }
  if (input.modelUrl && !/\.(glb|gltf)(\?.*)?$/i.test(input.modelUrl)) {
    warnings.push('modelUrl does not end with .glb or .gltf.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
