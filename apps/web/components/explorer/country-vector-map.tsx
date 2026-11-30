'use client';

import { useMemo } from 'react';
import { TERRITORIES, getTerritory } from '@/lib/geo/caribbean';
import {
  fitBBox,
  formatLonLat,
  padBBox,
  project,
  type BBox,
} from '@/lib/geo/geometry';

interface CountryVectorMapProps {
  countryId: string;
  className?: string;
}

const VIEW_W = 800;
const VIEW_H = 500;
const PADDING = 42;

function ringsToPath(
  rings: readonly (readonly [number, number])[][],
  fit: ReturnType<typeof fitBBox>,
): string {
  const segments: string[] = [];
  for (const ring of rings) {
    if (ring.length < 2) continue;
    let d = '';
    ring.forEach((pt, i) => {
      const [x, y] = project(pt, fit);
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    segments.push(`${d}Z`);
  }
  return segments.join(' ');
}

function bboxesOverlap(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function CountryVectorMap({
  countryId,
  className,
}: CountryVectorMapProps) {
  const territory = getTerritory(countryId);

  const geometry = useMemo(() => {
    if (!territory) return null;
    const viewBox = padBBox(territory.bbox, 0.16, 0.45);
    const fit = fitBBox(viewBox, VIEW_W, VIEW_H, PADDING);

    const activePath = ringsToPath(territory.rings, fit);
    const contextPaths = TERRITORIES.filter(
      (t) => t.id !== territory.id && bboxesOverlap(t.bbox, viewBox),
    ).map((t) => ({ id: t.id, d: ringsToPath(t.rings, fit) }));

    const [cx, cy] = project(territory.centroid, fit);
    const [bx0, by1] = project([territory.bbox[0], territory.bbox[1]], fit);
    const [bx1, by0] = project([territory.bbox[2], territory.bbox[3]], fit);

    // Compute clean graticule step based on viewBox span.
    const span = Math.max(viewBox[2] - viewBox[0], viewBox[3] - viewBox[1]);
    const step = span > 5 ? 2 : span > 2 ? 1 : span > 0.8 ? 0.5 : 0.25;
    const lonLines: { value: number; x: number }[] = [];
    for (
      let lon = Math.ceil(viewBox[0] / step) * step;
      lon <= viewBox[2];
      lon += step
    ) {
      const [x] = project([lon, territory.centroid[1]], fit);
      if (x > 20 && x < VIEW_W - 20) lonLines.push({ value: lon, x });
    }
    const latLines: { value: number; y: number }[] = [];
    for (
      let lat = Math.ceil(viewBox[1] / step) * step;
      lat <= viewBox[3];
      lat += step
    ) {
      const [, y] = project([territory.centroid[0], lat], fit);
      if (y > 20 && y < VIEW_H - 20) latLines.push({ value: lat, y });
    }

    return {
      activePath,
      contextPaths,
      centroid: [cx, cy] as const,
      bounds: {
        x: bx0,
        y: by0,
        w: Math.max(2, bx1 - bx0),
        h: Math.max(2, by1 - by0),
      },
      lonLines,
      latLines,
    };
  }, [territory]);

  if (!territory || !geometry) return null;

  return (
    <div className={`relative h-full w-full bg-black ${className ?? ''}`}>
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={`Vector boundary map of ${territory.name} in EPSG:4326`}
        className="h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Graticule hairlines */}
        <g stroke="rgba(255,255,255,0.08)" strokeWidth="1">
          {geometry.lonLines.map((line) => (
            <line
              key={`lon-${line.value}`}
              x1={line.x}
              y1={0}
              x2={line.x}
              y2={VIEW_H}
            />
          ))}
          {geometry.latLines.map((line) => (
            <line
              key={`lat-${line.value}`}
              x1={0}
              y1={line.y}
              x2={VIEW_W}
              y2={line.y}
            />
          ))}
        </g>

        {/* Neighboring territories for spatial context */}
        <g
          fill="rgba(255,255,255,0.03)"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="0.75"
        >
          {geometry.contextPaths.map((ctx) => (
            <path key={ctx.id} d={ctx.d} fillRule="evenodd" />
          ))}
        </g>

        {/* Bounding box frame */}
        <rect
          x={geometry.bounds.x}
          y={geometry.bounds.y}
          width={geometry.bounds.w}
          height={geometry.bounds.h}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="0.75"
          strokeDasharray="3 4"
        />

        {/* Selected territory boundary */}
        <path
          d={geometry.activePath}
          fill="rgba(255,255,255,0.1)"
          stroke="#ffffff"
          strokeWidth="1.35"
          fillRule="evenodd"
        />

        {/* Centroid crosshair */}
        <g stroke="#ffffff" strokeWidth="0.9">
          <line
            x1={geometry.centroid[0] - 8}
            y1={geometry.centroid[1]}
            x2={geometry.centroid[0] + 8}
            y2={geometry.centroid[1]}
          />
          <line
            x1={geometry.centroid[0]}
            y1={geometry.centroid[1] - 8}
            x2={geometry.centroid[0]}
            y2={geometry.centroid[1] + 8}
          />
          <circle
            cx={geometry.centroid[0]}
            cy={geometry.centroid[1]}
            r="2.5"
            fill="#000000"
          />
        </g>

        {/* Graticule labels */}
        <g
          fill="rgba(255,255,255,0.35)"
          fontSize="10"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {geometry.lonLines.map((line) => (
            <text key={`lon-lbl-${line.value}`} x={line.x + 4} y={14}>
              {Math.abs(line.value).toFixed(line.value % 1 === 0 ? 0 : 2)}°W
            </text>
          ))}
          {geometry.latLines.map((line) => (
            <text key={`lat-lbl-${line.value}`} x={VIEW_W - 42} y={line.y - 4}>
              {line.value.toFixed(line.value % 1 === 0 ? 0 : 2)}°N
            </text>
          ))}
        </g>
      </svg>

      <p className="pointer-events-none absolute bottom-3 left-3 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
        Vector · EPSG:4326 · {formatLonLat(territory.centroid)}
      </p>
    </div>
  );
}
