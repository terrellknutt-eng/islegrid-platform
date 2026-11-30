import data from './caribbean-units.json';
import { decodePolyline, type BBox, type LonLat, unionBBox } from './geometry';

export interface Territory {
  id: string;
  iso: string;
  name: string;
  group: string;
  status: string;
  /** Context-only units are drawn but not listed (e.g. Guantánamo Bay). */
  context: boolean;
  centroid: LonLat;
  bbox: BBox;
  areaKm2: number;
  polygons: number;
  rings: LonLat[][];
}

export const GEO_PROVENANCE = data.provenance;

export const TERRITORIES: readonly Territory[] = data.units.map((unit) => ({
  id: unit.id,
  iso: unit.iso,
  name: unit.name,
  group: unit.group,
  status: unit.status,
  context: unit.context,
  centroid: [unit.centroid[0] ?? 0, unit.centroid[1] ?? 0] as const,
  bbox: [
    unit.bbox[0] ?? 0,
    unit.bbox[1] ?? 0,
    unit.bbox[2] ?? 0,
    unit.bbox[3] ?? 0,
  ] as const,
  areaKm2: unit.areaKm2,
  polygons: unit.polygons,
  rings: unit.rings.map((ring) => decodePolyline(ring)),
}));

export const LISTED_TERRITORIES = TERRITORIES.filter((t) => !t.context);

export const TERRITORY_GROUPS = [
  'Greater Antilles',
  'Lucayan Archipelago',
  'Leeward Islands',
  'Windward Islands',
  'Southern Caribbean',
  'Leeward Antilles',
] as const;

export const REGION_BBOX: BBox = unionBBox(TERRITORIES.map((t) => t.bbox));

/** Order used by the hero when cycling through territories. */
export const FEATURED_IDS = [
  'JAM',
  'CUB',
  'BHS',
  'HTI',
  'DOM',
  'PRI',
  'TTO',
  'BRB',
  'LCA',
  'GLP',
  'CUW',
  'CYM',
] as const;

export function getTerritory(id: string): Territory | undefined {
  return TERRITORIES.find((t) => t.id === id);
}
