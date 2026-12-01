'use client';

// React-compatible mapping components. All share the framework-neutral core in ../embed/core.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  createIsleGridClient,
  validateVenueLayoutInput,
  type Bounds,
  type IsleGridClient,
  type LayerState,
  type MapLayerKey,
  type MapTheme,
  type ThemeName,
  type VenueLayoutInput,
} from '@islegrid/sdk';
import { mountIsleGridMap, type IsleGridMapHandle } from '../embed/core';

export { configureIsleGridMaps } from '../embed/core';

export interface IsleGridMapProps {
  apiBaseUrl?: string;
  client?: IsleGridClient;
  country?: string;
  layers?: readonly MapLayerKey[];
  bounds?: Bounds;
  venueId?: string;
  datasetId?: string;
  dateFrom?: string;
  dateTo?: string;
  year?: number;
  category?: string;
  theme?: ThemeName | Partial<MapTheme>;
  basemapStyle?: unknown;
  showLegend?: boolean;
  workerUrl?: string;
  height?: CSSProperties['height'];
  className?: string;
  style?: CSSProperties;
  onLayerState?: (states: Partial<Record<MapLayerKey, LayerState>>) => void;
}

/** General-purpose map: any combination of layers for a country, bounds or venue. */
export function IsleGridMap({
  height = 420,
  className,
  style,
  layers = ['venues'],
  ...props
}: IsleGridMapProps) {
  const ref = useRef<HTMLDivElement>(null);
  const handle = useRef<IsleGridMapHandle | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const key = JSON.stringify({
    ...props,
    layers,
    client: undefined,
    onLayerState: undefined,
  });

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let cancelled = false;
    mountIsleGridMap({ container, layers, ...props })
      .then((h) => {
        if (cancelled) h.destroy();
        else handle.current = h;
      })
      .catch((error: unknown) => setFailed(String(error)));
    return () => {
      cancelled = true;
      handle.current?.destroy();
      handle.current = null;
    };
    // Remount when serialisable inputs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (failed) {
    return (
      <div
        role="alert"
        className={className}
        style={{ height, padding: 16, ...style }}
      >
        Map unavailable: {failed}
      </div>
    );
  }
  return (
    <div
      ref={ref}
      className={className}
      style={{ height, position: 'relative', ...style }}
    />
  );
}

export interface VenueMapProps extends Omit<IsleGridMapProps, 'layers'> {
  venueId: string;
  showParking?: boolean;
  showEvents?: boolean;
  /** Facilities (entrances, bathrooms…) come from the venue layout; see VenueLayout3D. */
  showFacilities?: boolean;
}

export function VenueMap({
  venueId,
  showParking,
  showEvents,
  ...props
}: VenueMapProps) {
  const layers: MapLayerKey[] = ['venues'];
  if (showParking) layers.push('parking');
  if (showEvents) layers.push('events');
  return <IsleGridMap {...props} venueId={venueId} layers={layers} />;
}

export function EventHeatmap(props: Omit<IsleGridMapProps, 'layers'>) {
  return <IsleGridMap {...props} layers={['event-heatmap']} />;
}

export function CarnivalRouteMap({
  showEvents = false,
  ...props
}: Omit<IsleGridMapProps, 'layers'> & { showEvents?: boolean }) {
  return (
    <IsleGridMap
      {...props}
      layers={showEvents ? ['carnival-routes', 'events'] : ['carnival-routes']}
    />
  );
}

export function ParkingMap(props: Omit<IsleGridMapProps, 'layers'>) {
  return <IsleGridMap {...props} layers={['parking']} />;
}

export type AnalyticsMetric = 'hotspots' | 'event-heatmap' | 'foot-traffic';

/** Analytics layers. 'foot-traffic' is restricted and synthetic; it needs a server-side proxy. */
export function SpatialAnalyticsMap({
  metrics = ['hotspots'],
  ...props
}: Omit<IsleGridMapProps, 'layers'> & {
  metrics?: readonly AnalyticsMetric[];
}) {
  return <IsleGridMap {...props} layers={metrics} />;
}

export interface VenueLayout3DProps {
  venueId: string;
  apiBaseUrl?: string;
  client?: IsleGridClient;
  /**
   * URL of the ISLE GRID hosted 3D viewer (e.g. https://islegrid.com/venues/3d). When set, the
   * existing Three.js viewer is embedded; otherwise a validated 2D footprint fallback is shown.
   */
  viewerUrl?: string;
  theme?: ThemeName;
  height?: CSSProperties['height'];
  className?: string;
}

type LayoutState =
  | { status: 'loading' }
  | { status: 'ready'; layout: VenueLayoutInput; warnings: string[] }
  | { status: 'missing' | 'error'; message: string };

/** 3D venue layout. Fictional/unapproved layouts are always labelled; never use them for safety. */
export function VenueLayout3D({
  venueId,
  apiBaseUrl,
  client,
  viewerUrl,
  theme = 'islegrid',
  height = 480,
  className,
}: VenueLayout3DProps) {
  const api = useMemo(
    () => client ?? createIsleGridClient({ baseUrl: apiBaseUrl ?? '' }),
    [client, apiBaseUrl],
  );
  // Results are keyed by venue so switching venues shows loading without a synchronous reset.
  const [result, setResult] = useState<{
    venueId: string;
    state: LayoutState;
  } | null>(null);
  const state: LayoutState =
    result?.venueId === venueId ? result.state : { status: 'loading' };

  useEffect(() => {
    const controller = new AbortController();
    const setState = (next: LayoutState) => setResult({ venueId, state: next });
    api
      .getVenueLayout(venueId, controller.signal)
      .then((response) => {
        const raw = response as unknown as {
          item?: VenueLayoutInput;
        } & VenueLayoutInput;
        const layout = raw.item ?? raw;
        // The API may return a layout summary without geometry; never crash on partial layouts.
        if (!layout.boundary || !layout.buildingFootprint) {
          setState({
            status: 'ready',
            layout,
            warnings: [
              'The API did not provide layout geometry; showing the venue location only.',
            ],
          });
          return;
        }
        const result = validateVenueLayoutInput(layout);
        if (!result.valid)
          setState({ status: 'error', message: result.errors.join('; ') });
        else setState({ status: 'ready', layout, warnings: result.warnings });
      })
      .catch((error: { status?: number; message?: string }) => {
        if (controller.signal.aborted) return;
        setState(
          error.status === 404
            ? {
                status: 'missing',
                message: 'No approved layout is available for this venue.',
              }
            : {
                status: 'error',
                message: error.message ?? 'Layout request failed',
              },
        );
      });
    return () => controller.abort();
  }, [api, venueId]);

  const box: CSSProperties = {
    height,
    position: 'relative',
    border: '1px solid #3f3f46',
  };
  if (state.status !== 'ready') {
    return (
      <div
        className={className}
        style={{ ...box, padding: 16 }}
        role={state.status === 'loading' ? 'status' : 'alert'}
      >
        {state.status === 'loading' ? 'Loading venue layout…' : state.message}
      </div>
    );
  }
  const { layout } = state;
  const notice =
    layout.isFictional || layout.dataKind === 'synthetic'
      ? `FICTIONAL / SYNTHETIC LAYOUT — ${layout.fictionalDisclaimer ?? 'not a real venue plan'}`
      : !layout.operatorApproval?.approved
        ? 'Layout not operator-approved: do not use for navigation or emergency exits.'
        : null;
  return (
    <div className={className} style={box}>
      {notice ? (
        <div
          style={{
            background: '#7f1d1d',
            color: '#fff',
            padding: '6px 10px',
            font: '12px system-ui',
          }}
        >
          {notice}
        </div>
      ) : null}
      {state.warnings.length ? (
        <div
          style={{
            padding: '4px 10px',
            font: '12px system-ui',
            color: '#a1a1aa',
          }}
        >
          {state.warnings.join(' ')}
        </div>
      ) : null}
      {viewerUrl ? (
        <iframe
          title={`${layout.name} 3D layout`}
          src={`${viewerUrl}?venueId=${encodeURIComponent(venueId)}&theme=${theme}&embed=1`}
          style={{ width: '100%', height: 'calc(100% - 30px)', border: 0 }}
          loading="lazy"
          sandbox="allow-scripts allow-same-origin"
        />
      ) : (
        <IsleGridMap
          client={api}
          venueId={venueId}
          layers={['venues', 'parking']}
          theme={theme}
          height="calc(100% - 30px)"
        />
      )}
    </div>
  );
}
