'use client';

import { useMemo, useState } from 'react';
import { getVenueThemePalette, wgs84ToLocalMeters } from '@islegrid/maps';
import type {
  GeoPolygon,
  VenueInfoPoint,
  VenueLayerKey,
  VenueLayoutInput,
  VenueThemePreset,
} from '@islegrid/sdk';

export interface VenuePlan2DProps {
  venue: VenueLayoutInput;
  layers: Record<VenueLayerKey, boolean>;
  theme: VenueThemePreset;
  selectedId: string | null;
  onSelectInfo: (info: VenueInfoPoint | null) => void;
}

export function VenuePlan2D({
  venue,
  layers,
  theme,
  selectedId,
  onSelectInfo,
}: VenuePlan2DProps) {
  const [zoom, setZoom] = useState(1);
  const palette = useMemo(() => getVenueThemePalette(theme), [theme]);

  const origin = useMemo(
    () => ({
      longitude: venue.location.longitude,
      latitude: venue.location.latitude,
    }),
    [venue.location.latitude, venue.location.longitude],
  );

  const toSvgPoints = (polygon: GeoPolygon): string => {
    const ring = polygon.coordinates[0] ?? [];
    return ring
      .map((pos) => {
        const p = wgs84ToLocalMeters(pos, origin);
        return `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
      })
      .join(' ');
  };

  const viewBox = useMemo(() => {
    const halfW = 82 / zoom;
    const halfH = 66 / zoom;
    return `${-halfW} ${-halfH} ${halfW * 2} ${halfH * 2}`;
  }, [zoom]);

  const densityColor = (val: number) =>
    val >= 75
      ? palette.densityHigh
      : val >= 45
        ? palette.densityMid
        : palette.densityLow;

  return (
    <div className="relative h-full w-full overflow-hidden border border-white/15 bg-black">
      <svg
        role="img"
        aria-label={`2D architectural fallback plan for ${venue.name}`}
        viewBox={viewBox}
        className="h-full w-full select-none"
        style={{ background: palette.background }}
      >
        <defs>
          <pattern
            id="venue-2d-grid"
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 10 0 L 0 0 0 10"
              fill="none"
              stroke={palette.gridSecondary}
              strokeWidth="0.35"
            />
          </pattern>
        </defs>

        <rect
          x="-250"
          y="-250"
          width="500"
          height="500"
          fill="url(#venue-2d-grid)"
        />

        {/* Boundary & Building Footprint */}
        {layers.footprint && (
          <g>
            <polygon
              points={toSvgPoints(venue.boundary)}
              fill="none"
              stroke={palette.boundary}
              strokeWidth="0.7"
              strokeDasharray="2.5 1.8"
            />
            <polygon
              points={toSvgPoints(venue.buildingFootprint.polygon)}
              fill={palette.footprint}
              fillOpacity="0.45"
              stroke={palette.footprintEdge}
              strokeWidth="0.9"
            />
          </g>
        )}

        {/* Parking Areas */}
        {layers.parking &&
          venue.parking.map((lot) => {
            const p = wgs84ToLocalMeters(lot.coordinates, origin);
            const info: VenueInfoPoint = {
              id: lot.id,
              layer: 'parking',
              title: lot.name,
              subtitle: 'Parking area',
              coordinates: lot.coordinates,
              details: [
                {
                  label: 'Spaces',
                  value: lot.spaces != null ? String(lot.spaces) : 'Unverified',
                },
                ...(lot.distanceM != null
                  ? [{ label: 'Distance to gate', value: `${lot.distanceM} m` }]
                  : []),
                ...(lot.description
                  ? [{ label: 'Notes', value: lot.description }]
                  : []),
              ],
            };
            const isSelected = selectedId === lot.id;
            return (
              <g
                key={lot.id}
                onClick={() => onSelectInfo(info)}
                className="cursor-pointer"
              >
                {lot.polygon ? (
                  <polygon
                    points={toSvgPoints(lot.polygon)}
                    fill={palette.parking}
                    stroke={isSelected ? '#ffffff' : palette.boundary}
                    strokeWidth={isSelected ? '1.2' : '0.6'}
                  />
                ) : (
                  <rect
                    x={p.x - 2.5}
                    y={p.z - 2.5}
                    width="5"
                    height="5"
                    fill={palette.parking}
                    stroke={palette.boundary}
                    strokeWidth="0.6"
                  />
                )}
                <text
                  x={p.x}
                  y={p.z + 1}
                  textAnchor="middle"
                  fill="#a3a3a3"
                  fontSize="3.1"
                  fontFamily="ui-monospace, monospace"
                >
                  P
                </text>
              </g>
            );
          })}

        {/* Zones */}
        {layers.zones &&
          venue.zones.map((zone) => {
            const ring = zone.polygon.coordinates[0] ?? [];
            const pts = ring.map((pos) => wgs84ToLocalMeters(pos, origin));
            const cx =
              pts.reduce((acc, pt) => acc + pt.x, 0) / Math.max(pts.length, 1);
            const cz =
              pts.reduce((acc, pt) => acc + pt.z, 0) / Math.max(pts.length, 1);
            const isSelected = selectedId === zone.id;
            const info: VenueInfoPoint = {
              id: zone.id,
              layer: 'zones',
              title: zone.name,
              subtitle: `Zone · ${zone.kind.replace(/_/g, ' ')}`,
              details: [
                { label: 'Height', value: `${zone.heightM} m` },
                {
                  label: 'Floor elevation',
                  value: `${zone.floorElevationM ?? 0} m`,
                },
                {
                  label: 'Capacity',
                  value:
                    zone.capacityEstimate != null
                      ? String(zone.capacityEstimate)
                      : 'Not verified',
                },
                ...(zone.description
                  ? [{ label: 'Notes', value: zone.description }]
                  : []),
              ],
            };
            return (
              <g
                key={zone.id}
                onClick={() => onSelectInfo(info)}
                className="cursor-pointer"
              >
                <polygon
                  points={toSvgPoints(zone.polygon)}
                  fill={zone.color ?? palette.zoneColors[zone.kind]}
                  fillOpacity="0.68"
                  stroke={isSelected ? '#ffffff' : palette.footprintEdge}
                  strokeWidth={isSelected ? '1.3' : '0.45'}
                />
                <text
                  x={cx}
                  y={cz + 1}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="2.8"
                  fontFamily="ui-monospace, monospace"
                >
                  {zone.name.slice(0, 18)}
                </text>
              </g>
            );
          })}

        {/* Optional Aggregated Crowd Density */}
        {layers.crowdDensity &&
          venue.crowdDensity?.cells.map((cell) => {
            const p = wgs84ToLocalMeters(cell.coordinates, origin);
            const info: VenueInfoPoint = {
              id: cell.id,
              layer: 'crowdDensity',
              title: cell.label ?? `Density cell ${cell.id}`,
              subtitle: `Aggregated crowd density (${venue.crowdDensity?.dataKind ?? 'synthetic'})`,
              coordinates: cell.coordinates,
              details: [
                {
                  label: 'Value',
                  value: `${cell.density} (${venue.crowdDensity?.unit ?? 'relative_index'})`,
                },
                {
                  label: 'Method',
                  value: venue.crowdDensity?.methodologyNote ?? '',
                },
              ],
            };
            return (
              <rect
                key={cell.id}
                x={p.x - cell.widthM / 2}
                y={p.z - cell.depthM / 2}
                width={cell.widthM}
                height={cell.depthM}
                fill={densityColor(cell.density)}
                fillOpacity="0.38"
                stroke={densityColor(cell.density)}
                strokeWidth="0.45"
                className="cursor-pointer"
                onClick={() => onSelectInfo(info)}
              />
            );
          })}

        {/* Entrances / Gates */}
        {layers.entrances &&
          venue.entrances.map((gate) => {
            const p = wgs84ToLocalMeters(gate.coordinates, origin);
            const info: VenueInfoPoint = {
              id: gate.id,
              layer: 'entrances',
              title: gate.name,
              subtitle: `Entrance · ${gate.gateCode ?? gate.role}`,
              coordinates: gate.coordinates,
              details: [
                { label: 'Role', value: gate.role },
                ...(gate.laneCount != null
                  ? [{ label: 'Lanes', value: String(gate.laneCount) }]
                  : []),
                {
                  label: 'Step-free accessible',
                  value: gate.accessible ? 'Yes' : 'No / Unverified',
                },
              ],
            };
            return (
              <g
                key={gate.id}
                onClick={() => onSelectInfo(info)}
                className="cursor-pointer"
              >
                <circle
                  cx={p.x}
                  cy={p.z}
                  r={selectedId === gate.id ? 2.6 : 2.0}
                  fill={palette.markers.entrance}
                  stroke="#000000"
                  strokeWidth="0.5"
                />
              </g>
            );
          })}

        {/* Bathrooms */}
        {layers.bathrooms &&
          venue.bathrooms.map((wc) => {
            const p = wgs84ToLocalMeters(wc.coordinates, origin);
            const info: VenueInfoPoint = {
              id: wc.id,
              layer: 'bathrooms',
              title: wc.name,
              subtitle: `Restrooms · Level ${wc.level ?? 1}`,
              coordinates: wc.coordinates,
              details: [
                { label: 'Accessible', value: wc.accessible ? 'Yes' : 'No' },
                ...(wc.stallCount != null
                  ? [{ label: 'Stalls', value: String(wc.stallCount) }]
                  : []),
              ],
            };
            return (
              <rect
                key={wc.id}
                x={p.x - 1.7}
                y={p.z - 1.7}
                width="3.4"
                height="3.4"
                fill={palette.markers.bathroom}
                stroke="#000000"
                strokeWidth="0.45"
                className="cursor-pointer"
                onClick={() => onSelectInfo(info)}
              />
            );
          })}

        {/* Emergency Exits */}
        {layers.emergencyExits &&
          venue.emergencyExits.map((exit) => {
            const p = wgs84ToLocalMeters(exit.coordinates, origin);
            const approved =
              venue.operatorApproval.approved && exit.operatorApproved;
            const info: VenueInfoPoint = {
              id: exit.id,
              layer: 'emergencyExits',
              title: exit.name,
              subtitle: `Emergency exit · ${exit.exitCode}`,
              coordinates: exit.coordinates,
              details: [
                {
                  label: 'Operator approval',
                  value: approved ? 'Approved' : 'NOT APPROVED',
                },
                ...(exit.assemblyPoint
                  ? [{ label: 'Assembly point', value: exit.assemblyPoint }]
                  : []),
              ],
              safetyWarning: approved
                ? undefined
                : 'Unapproved layout: do NOT use for real emergency navigation.',
            };
            return (
              <polygon
                key={exit.id}
                points={`${p.x},${p.z - 2.4} ${p.x + 2.2},${p.z + 1.8} ${p.x - 2.2},${p.z + 1.8}`}
                fill={palette.markers.emergencyExit}
                stroke="#000000"
                strokeWidth="0.45"
                className="cursor-pointer"
                onClick={() => onSelectInfo(info)}
              />
            );
          })}

        {/* Accessibility Features */}
        {layers.accessibility &&
          venue.accessibility.map((feat) => {
            const p = wgs84ToLocalMeters(feat.coordinates, origin);
            const info: VenueInfoPoint = {
              id: feat.id,
              layer: 'accessibility',
              title: feat.name,
              subtitle: `Accessibility · ${feat.kind.replace(/_/g, ' ')}`,
              coordinates: feat.coordinates,
              details: [
                { label: 'Type', value: feat.kind.replace(/_/g, ' ') },
                ...(feat.description
                  ? [{ label: 'Notes', value: feat.description }]
                  : []),
              ],
            };
            return (
              <circle
                key={feat.id}
                cx={p.x}
                cy={p.z}
                r="1.9"
                fill={palette.markers.accessibility}
                stroke="#000000"
                strokeWidth="0.5"
                className="cursor-pointer"
                onClick={() => onSelectInfo(info)}
              />
            );
          })}
      </svg>

      {/* Top-right 2D zoom controls */}
      <div className="absolute right-3 top-3 flex items-center gap-1.5">
        <span className="border border-white/20 bg-black/85 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-300">
          N ↑ · 2D Plan
        </span>
        <button
          type="button"
          aria-label="Zoom in 2D plan"
          onClick={() =>
            setZoom((z) => Math.min(2.6, Number((z + 0.25).toFixed(2))))
          }
          className="border border-white/25 bg-black/85 px-2 py-1 font-mono text-xs text-neutral-200 hover:border-white hover:text-white"
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out 2D plan"
          onClick={() =>
            setZoom((z) => Math.max(0.6, Number((z - 0.25).toFixed(2))))
          }
          className="border border-white/25 bg-black/85 px-2 py-1 font-mono text-xs text-neutral-200 hover:border-white hover:text-white"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          className="border border-white/25 bg-black/85 px-2 py-1 font-mono text-[10px] uppercase text-neutral-300 hover:border-white hover:text-white"
        >
          Reset
        </button>
      </div>

      {/* Bottom scale bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 border border-white/15 bg-black/80 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
        2D SVG fallback · Grid = 10 m · Tap any feature to inspect
      </div>
    </div>
  );
}
