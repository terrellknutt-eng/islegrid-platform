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
  assertNoUrlSecrets,
  createIsleGridClient,
  validateVenueLayoutInput,
  type Bounds,
  type IsleGridClient,
  type LayerState,
  type MapLayerKey,
  type MapTheme,
  type ThemeName,
  type VenueInfoPoint,
  type VenueLayoutInput,
  type VenueMapPluginContract,
  type VenuePluginError,
  type VenuePluginStatus,
  type VenueViewerMode,
} from '@islegrid/sdk';
import { mountIsleGridMap, type IsleGridMapHandle } from '../embed/core';

export { configureIsleGridMaps } from '../embed/core';

export interface IsleGridMapProps {
  apiBaseUrl?: string;
  client?: IsleGridClient;
  /** Optional short-lived scoped embed token (Authorization: Bearer, never in URLs). */
  embedToken?: string;
  getEmbedToken?: () =>
    string | null | undefined | Promise<string | null | undefined>;
  country?: string;
  layers?: readonly MapLayerKey[];
  permittedLayers?: readonly MapLayerKey[];
  bounds?: Bounds;
  venueId?: string;
  eventId?: string;
  layoutVersion?: string;
  datasetId?: string;
  dateFrom?: string;
  dateTo?: string;
  year?: number;
  category?: string;
  theme?: ThemeName | Partial<MapTheme>;
  language?: string;
  mode?: VenueViewerMode;
  basemapStyle?: unknown;
  showLegend?: boolean;
  workerUrl?: string;
  height?: CSSProperties['height'];
  className?: string;
  style?: CSSProperties;
  onLayerState?: (states: Partial<Record<MapLayerKey, LayerState>>) => void;
  onStatusChange?: (status: VenuePluginStatus) => void;
  onModeChange?: (mode: VenueViewerMode) => void;
  onSelectFeature?: (feature: VenueInfoPoint | null) => void;
  onError?: (error: VenuePluginError) => void;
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
    getEmbedToken: undefined,
    onLayerState: undefined,
    onStatusChange: undefined,
    onModeChange: undefined,
    onSelectFeature: undefined,
    onError: undefined,
  });

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let cancelled = false;
    mountIsleGridMap({
      container,
      layers,
      height:
        typeof height === 'number' || typeof height === 'string'
          ? height
          : undefined,
      ...props,
    })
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
      style={{
        height,
        position: 'relative',
        isolation: 'isolate',
        contain: 'layout style',
        ...style,
      }}
    />
  );
}

export interface VenueMapProps
  extends Omit<IsleGridMapProps, 'layers' | 'venueId'>, VenueMapPluginContract {
  showParking?: boolean;
  showEvents?: boolean;
  /** Facilities (entrances, bathrooms…) come from the venue layout; see VenueLayout3D. */
  showFacilities?: boolean;
}

export function VenueMap({
  venueId,
  eventId,
  layoutVersion,
  locale,
  language,
  permittedLayers,
  mode = '3d',
  showParking,
  showEvents,
  enabledLayers: _enabledLayers,
  showFacilities: _showFacilities,
  ...props
}: VenueMapProps) {
  void _enabledLayers;
  void _showFacilities;
  const derivedLayers: MapLayerKey[] = ['venues'];
  if (showParking) derivedLayers.push('parking');
  if (showEvents) derivedLayers.push('events');
  return (
    <IsleGridMap
      {...props}
      venueId={venueId}
      eventId={eventId}
      layoutVersion={layoutVersion}
      language={language ?? locale}
      mode={mode}
      layers={permittedLayers ?? derivedLayers}
      permittedLayers={permittedLayers}
    />
  );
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

export interface VenueLayout3DProps extends VenueMapPluginContract {
  client?: IsleGridClient;
  /**
   * URL of the ISLE GRID hosted 3D viewer (e.g. https://islegrid.com/venues/3d). When set, the
   * existing Three.js viewer is embedded; otherwise a validated 2D footprint fallback is shown.
   */
  viewerUrl?: string;
  theme?: ThemeName | Partial<MapTheme>;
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
  eventId,
  layoutVersion,
  apiBaseUrl,
  client,
  viewerUrl,
  theme = 'islegrid',
  locale = 'en-JM',
  enabledLayers,
  mode = '3d',
  onStatusChange,
  onError,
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
    onStatusChange?.('loading');
    const setState = (next: LayoutState) => {
      setResult({ venueId, state: next });
      if (next.status === 'ready') onStatusChange?.('ready');
      else if (next.status === 'missing') onStatusChange?.('unavailable');
      else if (next.status === 'error') {
        onStatusChange?.('error');
        onError?.({ code: 'venue_layout_error', message: next.message });
      }
    };
    api
      .getVenueLayout(venueId, {
        eventId,
        layoutVersion,
        signal: controller.signal,
      })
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
        const validation = validateVenueLayoutInput(layout);
        if (!validation.valid)
          setState({ status: 'error', message: validation.errors.join('; ') });
        else
          setState({ status: 'ready', layout, warnings: validation.warnings });
      })
      .catch((error: { status?: number; code?: string; message?: string }) => {
        if (controller.signal.aborted) return;
        if (error.status === 404) {
          setState({
            status: 'missing',
            message: 'No approved layout is available for this venue.',
          });
        } else if (error.status === 401 || error.status === 403) {
          setResult({
            venueId,
            state: {
              status: 'error',
              message: 'Layout access requires an authorized server proxy.',
            },
          });
          onStatusChange?.('restricted');
          onError?.({
            code: error.code ?? 'restricted',
            message: error.message ?? 'Layout access restricted',
          });
        } else {
          setState({
            status: 'error',
            message: error.message ?? 'Layout request failed',
          });
        }
      });
    return () => controller.abort();
  }, [api, venueId, eventId, layoutVersion, onStatusChange, onError]);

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
        (() => {
          assertNoUrlSecrets(viewerUrl);
          return (
            <iframe
              title={`${layout.name} 3D layout`}
              src={`${viewerUrl}?${new URLSearchParams({
                venueId,
                ...(eventId ? { eventId } : {}),
                ...(layoutVersion ? { layoutVersion } : {}),
                ...(enabledLayers?.length
                  ? { layers: enabledLayers.join(',') }
                  : {}),
                theme: typeof theme === 'string' ? theme : 'custom',
                locale,
                mode,
                embed: '1',
              }).toString()}`}
              style={{ width: '100%', height: 'calc(100% - 30px)', border: 0 }}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts"
            />
          );
        })()
      ) : (
        <IsleGridMap
          client={api}
          venueId={venueId}
          eventId={eventId}
          layoutVersion={layoutVersion}
          language={locale}
          mode={mode}
          layers={['venues', 'parking']}
          theme={theme}
          height="calc(100% - 30px)"
        />
      )}
    </div>
  );
}
