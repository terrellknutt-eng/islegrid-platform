// Framework-neutral map renderer shared by the React components, the <islegrid-map> custom
// element and the iframe page. Browser-only: call from client code.

import {
  createIsleGridClient,
  fetchLayer,
  MAP_LAYER_KEYS,
  resolveTheme,
  type Bounds,
  type IsleGridClient,
  type LayerResult,
  type LayerState,
  type MapLayerKey,
  type MapQuery,
  type MapTheme,
  type ThemeName,
} from '@islegrid/sdk';

export interface IsleGridMapOptions extends MapQuery {
  container: HTMLElement;
  /** Public API base URL or same-origin proxy. Never pass an API key to browser code. */
  apiBaseUrl?: string;
  /** Pre-built client (e.g. with a custom fetcher). Takes precedence over apiBaseUrl. */
  client?: IsleGridClient;
  layers?: readonly MapLayerKey[];
  theme?: ThemeName | Partial<MapTheme>;
  /** Optional MapLibre style URL/object for a basemap; default is a tile-free background. */
  basemapStyle?: unknown;
  showLegend?: boolean;
  interactive?: boolean;
  /** URL of the MapLibre worker bundle; see configureIsleGridMaps. */
  workerUrl?: string;
  onLayerState?: (states: Partial<Record<MapLayerKey, LayerState>>) => void;
}

let defaultWorkerUrl: string | undefined;

/**
 * MapLibre runs a web worker. Bundlers often cannot locate it, so host apps serve
 * `maplibre-gl/dist/maplibre-gl-worker.mjs` (the website uses /maplibre-worker.js) and pass its URL.
 */
export function configureIsleGridMaps(config: { workerUrl?: string }): void {
  defaultWorkerUrl = config.workerUrl;
}

export interface IsleGridMapHandle {
  readonly states: Partial<Record<MapLayerKey, LayerState>>;
  update(
    query: Partial<MapQuery> & { layers?: readonly MapLayerKey[] },
  ): Promise<void>;
  destroy(): void;
}

const CARIBBEAN_BOUNDS: Bounds = [-86, 9.5, -58.5, 27.5];
const LABELS: Record<MapLayerKey, string> = {
  venues: 'Venues',
  events: 'Events',
  'event-heatmap': 'Event listing density',
  hotspots: 'Analytics hotspots',
  'carnival-routes': 'Carnival routes',
  parking: 'Parking',
  'foot-traffic': 'Aggregated mobility',
  gates: 'Gate aggregates',
};

function describe(state: LayerState | undefined): string {
  if (!state || state.status === 'loading') return 'Loading…';
  switch (state.status) {
    case 'ready':
      return `${state.features} mapped${state.unmapped ? `, ${state.unmapped} without location` : ''} · ${state.dataKind}`;
    case 'empty':
      return 'No data available';
    case 'restricted':
      return 'Restricted (server-side access required)';
    case 'unavailable':
      return 'Not available from the API';
    default:
      return `Error: ${state.message}`;
  }
}

function layerSpecs(key: MapLayerKey, theme: MapTheme) {
  const src = `ig-${key}`;
  if (key === 'event-heatmap') {
    return [
      {
        id: `${src}-heat`,
        type: 'heatmap',
        source: src,
        paint: {
          'heatmap-radius': 28,
          'heatmap-intensity': 1,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(0,0,0,0)',
            0.3,
            theme.heatmap[0],
            0.6,
            theme.heatmap[1],
            1,
            theme.heatmap[2],
          ],
        },
      },
    ];
  }
  const color = ['parking', 'gates', 'foot-traffic'].includes(key)
    ? theme.secondary
    : theme.primary;
  return [
    {
      id: `${src}-fill`,
      type: 'fill',
      source: src,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': color, 'fill-opacity': 0.25 },
    },
    {
      id: `${src}-line`,
      type: 'line',
      source: src,
      filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
      paint: {
        'line-color': color,
        'line-width': key === 'carnival-routes' ? 4 : 1.5,
      },
    },
    {
      id: `${src}-point`,
      type: 'circle',
      source: src,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': key === 'venues' ? 6 : 4,
        'circle-color': color,
        'circle-stroke-color': theme.background,
        'circle-stroke-width': 1,
        // Synthetic features are drawn hollow so they are visually distinct from observed data.
        'circle-opacity': [
          'case',
          ['==', ['get', 'data_kind'], 'synthetic'],
          0.25,
          0.9,
        ],
      },
    },
  ];
}

function extent(results: LayerResult[]): Bounds | null {
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  const visit = (c: unknown): void => {
    if (
      Array.isArray(c) &&
      typeof c[0] === 'number' &&
      typeof c[1] === 'number'
    ) {
      w = Math.min(w, c[0]);
      e = Math.max(e, c[0]);
      s = Math.min(s, c[1]);
      n = Math.max(n, c[1]);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  for (const r of results)
    for (const f of r.data.features) visit(f.geometry?.coordinates);
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

export async function mountIsleGridMap(
  options: IsleGridMapOptions,
): Promise<IsleGridMapHandle> {
  const { container } = options;
  const theme = resolveTheme(options.theme);
  const client =
    options.client ??
    createIsleGridClient({ baseUrl: options.apiBaseUrl ?? '' });
  let query: MapQuery = { ...options };
  let layers = (options.layers ?? ['venues']).filter((k) =>
    MAP_LAYER_KEYS.includes(k),
  );
  const states: Partial<Record<MapLayerKey, LayerState>> = {};

  container.style.position ||= 'relative';
  container.style.minHeight ||= '320px';
  container.setAttribute('role', 'region');
  container.setAttribute('aria-label', 'ISLE GRID map');
  const mapEl = document.createElement('div');
  mapEl.style.cssText = 'position:absolute;inset:0;';
  const legend = document.createElement('div');
  legend.setAttribute('aria-live', 'polite');
  legend.style.cssText =
    `position:absolute;left:8px;bottom:8px;max-width:min(320px,calc(100% - 16px));z-index:2;` +
    `font:12px/1.4 system-ui,sans-serif;background:${theme.background}e6;color:${theme.text};` +
    `padding:8px 10px;border:1px solid ${theme.muted}55;`;
  container.append(mapEl, legend);

  const render = () => {
    const synthetic = Object.values(states).some(
      (s) =>
        s?.status === 'ready' &&
        (s.dataKind === 'synthetic' || s.dataKind === 'mixed'),
    );
    legend.replaceChildren();
    if (synthetic) {
      const banner = document.createElement('strong');
      banner.textContent =
        'Includes SYNTHETIC data — not observed measurements';
      banner.style.cssText = 'display:block;margin-bottom:4px;color:#fca5a5;';
      legend.append(banner);
    }
    if (options.showLegend === false) return;
    for (const key of layers) {
      const row = document.createElement('div');
      row.textContent = `${LABELS[key]}: ${describe(states[key])}`;
      legend.append(row);
    }
    const credit = document.createElement('div');
    credit.style.cssText = `margin-top:4px;color:${theme.muted};`;
    credit.textContent = 'Data: ISLE GRID API · sources and licences per layer';
    legend.append(credit);
    options.onLayerState?.({ ...states });
  };

  let maplibre: typeof import('maplibre-gl');
  try {
    maplibre = await import('maplibre-gl');
    const workerUrl = options.workerUrl ?? defaultWorkerUrl;
    if (workerUrl) maplibre.setWorkerUrl(workerUrl);
  } catch (error) {
    states.venues = {
      status: 'error',
      message: `Map library failed to load: ${String(error)}`,
    };
    render();
    return {
      states,
      update: async () => {},
      destroy: () => container.replaceChildren(),
    };
  }
  const map = new maplibre.Map({
    container: mapEl,
    style: (options.basemapStyle as never) ?? {
      version: 8,
      sources: {},
      layers: [
        {
          id: 'bg',
          type: 'background',
          paint: { 'background-color': theme.background },
        },
      ],
    },
    bounds: (options.bounds ?? CARIBBEAN_BOUNDS) as [
      number,
      number,
      number,
      number,
    ],
    interactive: options.interactive !== false,
    attributionControl: false,
  });
  map.addControl(
    new maplibre.NavigationControl({ showCompass: false }),
    'top-right',
  );
  const ready = new Promise<void>((resolve) =>
    map.once('load', () => resolve()),
  );
  let controller: AbortController | null = null;

  async function load(): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    for (const key of layers) states[key] = { status: 'loading' };
    render();
    const results = await Promise.all(
      layers.map((key) =>
        fetchLayer(client, key, query, signal).catch(() => null),
      ),
    );
    if (signal.aborted) return;
    await ready;
    for (const key of MAP_LAYER_KEYS) {
      for (const spec of layerSpecs(key, theme))
        if (map.getLayer(spec.id)) map.removeLayer(spec.id);
      if (map.getSource(`ig-${key}`)) map.removeSource(`ig-${key}`);
    }
    const loaded = results.filter((r): r is LayerResult => r !== null);
    for (const result of loaded) {
      states[result.key] = result.state;
      map.addSource(`ig-${result.key}`, {
        type: 'geojson',
        data: result.data as never,
      });
      for (const spec of layerSpecs(result.key, theme))
        map.addLayer(spec as never);
    }
    const box = query.bounds ?? extent(loaded);
    if (box)
      map.fitBounds(box as [number, number, number, number], {
        padding: 40,
        maxZoom: 15,
        duration: 0,
      });
    render();
  }

  map.on('click', (event) => {
    const hit = map.queryRenderedFeatures(event.point)[0];
    if (!hit?.properties) return;
    const p = hit.properties as Record<string, unknown>;
    const el = document.createElement('div');
    el.style.cssText = 'font:12px system-ui;color:#111;max-width:240px';
    el.textContent = [
      p.name,
      p.category,
      p.data_kind && `classification: ${p.data_kind}`,
    ]
      .filter(Boolean)
      .join(' · ');
    new maplibre.Popup({ closeButton: true })
      .setLngLat(event.lngLat)
      .setDOMContent(el)
      .addTo(map);
  });

  await load();
  return {
    states,
    async update(next) {
      if (next.layers)
        layers = next.layers.filter((k) => MAP_LAYER_KEYS.includes(k));
      query = { ...query, ...next };
      await load();
    },
    destroy() {
      controller?.abort();
      map.remove();
      container.replaceChildren();
    },
  };
}
