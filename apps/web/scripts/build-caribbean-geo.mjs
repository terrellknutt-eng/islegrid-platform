#!/usr/bin/env node
// Builds apps/web/lib/geo/caribbean-units.json from Natural Earth 1:10m
// Admin 0 – Map Units (public domain). Run offline against a local download:
//
//   curl -L -o /tmp/ne_10m_admin_0_map_units.geojson \
//     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_map_units.geojson
//   node apps/web/scripts/build-caribbean-geo.mjs /tmp/ne_10m_admin_0_map_units.geojson
//
// The output keeps only Caribbean island map units, simplifies rings with
// Douglas–Peucker, and stores each ring as a Google polyline string (1e-4°).
// Coordinates are WGS84 (EPSG:4326), [longitude, latitude].

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_URI =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_map_units.geojson';
const TOLERANCE_DEG = 0.003;
const PRECISION = 1e4;
const EARTH_RADIUS_KM = 6371.0088;

// GU_A3 code -> display metadata. Mainland coasts are intentionally excluded.
const UNITS = {
  CUB: { name: 'Cuba', group: 'Greater Antilles', status: 'Sovereign state' },
  USG: {
    name: 'Guantánamo Bay',
    group: 'Greater Antilles',
    status: 'US naval base (leased)',
    context: true,
  },
  JAM: {
    name: 'Jamaica',
    group: 'Greater Antilles',
    status: 'Sovereign state',
  },
  HTI: { name: 'Haiti', group: 'Greater Antilles', status: 'Sovereign state' },
  DOM: {
    name: 'Dominican Republic',
    group: 'Greater Antilles',
    status: 'Sovereign state',
  },
  PRI: {
    name: 'Puerto Rico',
    group: 'Greater Antilles',
    status: 'Territory of the United States',
  },
  CYM: {
    name: 'Cayman Islands',
    group: 'Greater Antilles',
    status: 'British Overseas Territory',
  },
  BQI: {
    name: 'Navassa Island',
    group: 'Greater Antilles',
    status: 'US unincorporated territory',
    context: true,
  },
  BHS: {
    name: 'The Bahamas',
    group: 'Lucayan Archipelago',
    status: 'Sovereign state',
  },
  TCA: {
    name: 'Turks and Caicos Islands',
    group: 'Lucayan Archipelago',
    status: 'British Overseas Territory',
  },
  VIR: {
    name: 'US Virgin Islands',
    group: 'Leeward Islands',
    status: 'Territory of the United States',
  },
  VGB: {
    name: 'British Virgin Islands',
    group: 'Leeward Islands',
    status: 'British Overseas Territory',
  },
  AIA: {
    name: 'Anguilla',
    group: 'Leeward Islands',
    status: 'British Overseas Territory',
  },
  MAF: {
    name: 'Saint Martin',
    group: 'Leeward Islands',
    status: 'Overseas collectivity of France',
  },
  SXM: {
    name: 'Sint Maarten',
    group: 'Leeward Islands',
    status: 'Constituent country of the Netherlands',
  },
  BLM: {
    name: 'Saint Barthélemy',
    group: 'Leeward Islands',
    status: 'Overseas collectivity of France',
  },
  KNA: {
    name: 'Saint Kitts and Nevis',
    group: 'Leeward Islands',
    status: 'Sovereign state',
  },
  ACA: {
    name: 'Antigua and Barbuda',
    group: 'Leeward Islands',
    status: 'Sovereign state',
    merge: 'ATG',
  },
  ACB: {
    name: 'Antigua and Barbuda',
    group: 'Leeward Islands',
    status: 'Sovereign state',
    merge: 'ATG',
  },
  MSR: {
    name: 'Montserrat',
    group: 'Leeward Islands',
    status: 'British Overseas Territory',
  },
  GLP: {
    name: 'Guadeloupe',
    group: 'Leeward Islands',
    status: 'Overseas region of France',
  },
  DMA: {
    name: 'Dominica',
    group: 'Windward Islands',
    status: 'Sovereign state',
  },
  MTQ: {
    name: 'Martinique',
    group: 'Windward Islands',
    status: 'Overseas region of France',
  },
  LCA: {
    name: 'Saint Lucia',
    group: 'Windward Islands',
    status: 'Sovereign state',
  },
  VCT: {
    name: 'Saint Vincent and the Grenadines',
    group: 'Windward Islands',
    status: 'Sovereign state',
  },
  GRD: {
    name: 'Grenada',
    group: 'Windward Islands',
    status: 'Sovereign state',
  },
  BRB: {
    name: 'Barbados',
    group: 'Windward Islands',
    status: 'Sovereign state',
  },
  TTO: {
    name: 'Trinidad and Tobago',
    group: 'Southern Caribbean',
    status: 'Sovereign state',
  },
  ABW: {
    name: 'Aruba',
    group: 'Leeward Antilles',
    status: 'Constituent country of the Netherlands',
  },
  CUW: {
    name: 'Curaçao',
    group: 'Leeward Antilles',
    status: 'Constituent country of the Netherlands',
  },
  NLY: {
    name: 'Caribbean Netherlands',
    group: 'Leeward Antilles',
    status: 'Special municipalities of the Netherlands',
  },
};

const ISO = {
  CUB: 'CU',
  JAM: 'JM',
  HTI: 'HT',
  DOM: 'DO',
  PRI: 'PR',
  CYM: 'KY',
  BHS: 'BS',
  TCA: 'TC',
  VIR: 'VI',
  VGB: 'VG',
  AIA: 'AI',
  MAF: 'MF',
  SXM: 'SX',
  BLM: 'BL',
  KNA: 'KN',
  ATG: 'AG',
  MSR: 'MS',
  GLP: 'GP',
  DMA: 'DM',
  MTQ: 'MQ',
  LCA: 'LC',
  VCT: 'VC',
  GRD: 'GD',
  BRB: 'BB',
  TTO: 'TT',
  ABW: 'AW',
  CUW: 'CW',
  NLY: 'BQ',
  USG: '',
  BQI: '',
};

function perpendicularDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len),
  );
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function simplify(points, tolerance) {
  if (points.length <= 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    let maxDistance = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistance(points[i], points[start], points[end]);
      if (d > maxDistance) {
        maxDistance = d;
        index = i;
      }
    }
    if (maxDistance > tolerance && index > 0) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function encodeValue(value) {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  return out + String.fromCharCode(v + 63);
}

function encodeRing(ring) {
  let prevX = 0;
  let prevY = 0;
  let out = '';
  for (const [lon, lat] of ring) {
    const x = Math.round(lon * PRECISION);
    const y = Math.round(lat * PRECISION);
    out += encodeValue(x - prevX) + encodeValue(y - prevY);
    prevX = x;
    prevY = y;
  }
  return out;
}

// Spherical polygon area (km²), same approach as d3-geo's geoArea.
function ringArea(ring) {
  const rad = Math.PI / 180;
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [l0, p0] = ring[i];
    const [l1, p1] = ring[i + 1];
    sum += (l1 - l0) * rad * (2 + Math.sin(p0 * rad) + Math.sin(p1 * rad));
  }
  return Math.abs((sum * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2);
}

const input = process.argv[2];
if (!input) {
  console.error(
    'Usage: build-caribbean-geo.mjs <ne_10m_admin_0_map_units.geojson>',
  );
  process.exit(1);
}
const raw = readFileSync(input);
const sha256 = createHash('sha256').update(raw).digest('hex');
const collection = JSON.parse(raw.toString('utf8'));

const merged = new Map();
for (const feature of collection.features) {
  const code = feature.properties.GU_A3;
  const meta = UNITS[code];
  if (!meta) continue;
  const id = meta.merge ?? code;
  const polygons =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
  const entry = merged.get(id) ?? {
    id,
    iso: ISO[id] ?? '',
    name: meta.name,
    group: meta.group,
    status: meta.status,
    context: Boolean(meta.context),
    polygons: [],
  };
  entry.polygons.push(...polygons);
  merged.set(id, entry);
}

const missing = Object.keys(UNITS).filter(
  (code) => !collection.features.some((f) => f.properties.GU_A3 === code),
);
if (missing.length) throw new Error(`Missing map units: ${missing.join(', ')}`);

const round = (n, d = 4) => Number(n.toFixed(d));
const units = [...merged.values()].map((unit) => {
  let area = 0;
  let cx = 0;
  let cy = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const rings = [];
  for (const polygon of unit.polygons) {
    polygon.forEach((ring, ringIndex) => {
      const a = ringArea(ring) * (ringIndex === 0 ? 1 : -1);
      area += a;
      if (ringIndex === 0) {
        let rx = 0;
        let ry = 0;
        for (const [x, y] of ring) {
          rx += x;
          ry += y;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
        cx += (rx / ring.length) * a;
        cy += (ry / ring.length) * a;
      }
      const simplified = simplify(ring, TOLERANCE_DEG);
      if (simplified.length >= 4) rings.push(encodeRing(simplified));
      else if (ringIndex === 0) rings.push(encodeRing(ring));
    });
  }
  return {
    id: unit.id,
    iso: unit.iso,
    name: unit.name,
    group: unit.group,
    status: unit.status,
    context: unit.context,
    centroid: [round(cx / area), round(cy / area)],
    bbox: [round(minX), round(minY), round(maxX), round(maxY)],
    areaKm2: Math.round(area),
    polygons: unit.polygons.length,
    rings,
  };
});

const order = Object.keys(UNITS).map((code) => UNITS[code].merge ?? code);
units.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

const output = {
  provenance: {
    data_kind: 'observed',
    source: 'Natural Earth 1:10m Cultural Vectors — Admin 0 Map Units',
    source_uri: SOURCE_URI,
    source_sha256: sha256,
    license: 'Public domain (Natural Earth terms of use)',
    crs: 'EPSG:4326',
    retrieved: new Date().toISOString().slice(0, 10),
    method: `Caribbean island map units selected by GU_A3; Antigua and Barbuda merged; rings simplified with Douglas–Peucker (${TOLERANCE_DEG}°); coordinates encoded as polylines at 1e-4°. Areas are spherical (R = ${EARTH_RADIUS_KM} km) and centroids area-weighted ring means, computed from unsimplified 1:10m geometry.`,
  },
  units,
};

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, '../lib/geo/caribbean-units.json');
writeFileSync(target, `${JSON.stringify(output, null, 2)}\n`);
console.log(`Wrote ${units.length} units to ${target}`);
