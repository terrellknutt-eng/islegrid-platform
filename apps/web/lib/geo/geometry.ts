// Pure geometry helpers for the dot-matrix map. No DOM access here so the
// functions can be unit-tested and reused on the server.
// Coordinates are WGS84 [longitude, latitude] unless stated otherwise.

export type LonLat = readonly [number, number];
export type BBox = readonly [number, number, number, number]; // [w, s, e, n]

const DEG = Math.PI / 180;
const MAX_LAT = 85.05112878;

/** Decodes a Google polyline string into [lon, lat] pairs (x first). */
export function decodePolyline(encoded: string, precision = 1e4): LonLat[] {
  const points: LonLat[] = [];
  let index = 0;
  let x = 0;
  let y = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= encoded.length) throw new Error('Truncated polyline');
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    x += next();
    y += next();
    points.push([x / precision, y / precision]);
  }
  return points;
}

/** Spherical Web Mercator in radians-based units (unitless, y grows north). */
export function mercator([lon, lat]: LonLat): [number, number] {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  return [lon * DEG, Math.log(Math.tan(Math.PI / 4 + (clamped * DEG) / 2))];
}

export interface Fit {
  scale: number;
  offsetX: number;
  offsetY: number;
  minX: number;
  maxY: number;
}

/**
 * Fits a lon/lat bounding box into a width × height plane (y down) while
 * preserving the Mercator aspect ratio. `padding` is in output units.
 */
export function fitBBox(
  bbox: BBox,
  width: number,
  height: number,
  padding = 0,
): Fit {
  const [minX, minY] = mercator([bbox[0], bbox[1]]);
  const [maxX, maxY] = mercator([bbox[2], bbox[3]]);
  const spanX = Math.max(maxX - minX, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const innerW = Math.max(width - padding * 2, 1);
  const innerH = Math.max(height - padding * 2, 1);
  const scale = Math.min(innerW / spanX, innerH / spanY);
  return {
    scale,
    offsetX: (width - spanX * scale) / 2,
    offsetY: (height - spanY * scale) / 2,
    minX,
    maxY,
  };
}

export function project(point: LonLat, fit: Fit): [number, number] {
  const [x, y] = mercator(point);
  return [
    (x - fit.minX) * fit.scale + fit.offsetX,
    (fit.maxY - y) * fit.scale + fit.offsetY,
  ];
}

/**
 * Expands a bbox by a fraction of its span and enforces a minimum span (in
 * degrees) so that very small islands still show surrounding context.
 */
export function padBBox(bbox: BBox, fraction: number, minSpan = 0): BBox {
  const cx = (bbox[0] + bbox[2]) / 2;
  const cy = (bbox[1] + bbox[3]) / 2;
  const halfW = Math.max(
    ((bbox[2] - bbox[0]) * (1 + fraction * 2)) / 2,
    minSpan / 2,
  );
  const halfH = Math.max(
    ((bbox[3] - bbox[1]) * (1 + fraction * 2)) / 2,
    minSpan / 2,
  );
  return [cx - halfW, cy - halfH, cx + halfW, cy + halfH];
}

export function unionBBox(boxes: readonly BBox[]): BBox {
  if (boxes.length === 0) throw new Error('No bounding boxes');
  return boxes.reduce<BBox>(
    (acc, b) => [
      Math.min(acc[0], b[0]),
      Math.min(acc[1], b[1]),
      Math.max(acc[2], b[2]),
      Math.max(acc[3], b[3]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
}

/** Formats a coordinate as e.g. 18.11° N, 77.25° W. */
export function formatLonLat([lon, lat]: LonLat, digits = 2): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(digits)}° ${ns}, ${Math.abs(lon).toFixed(digits)}° ${ew}`;
}

/**
 * Maps every target index to a source index so that particles can morph
 * between dot sets of different sizes. Both sets must be pre-sorted by the
 * same key; the mapping is monotonic and spreads sources evenly.
 */
export function mapIndices(
  sourceCount: number,
  targetCount: number,
): Int32Array {
  const out = new Int32Array(targetCount);
  if (sourceCount === 0) {
    out.fill(-1);
    return out;
  }
  for (let i = 0; i < targetCount; i++) {
    out[i] = Math.min(
      sourceCount - 1,
      Math.floor(((i + 0.5) * sourceCount) / targetCount),
    );
  }
  return out;
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Grid spacing (CSS px) tuned for legibility and mobile performance. */
export function gridSpacing(
  width: number,
  height: number,
  coarse = false,
): number {
  const target = coarse ? 120 : 190;
  const s = Math.max(width, height * 1.4) / target;
  return Math.max(coarse ? 5 : 4.5, Math.min(9, s));
}
