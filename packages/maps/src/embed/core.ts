// Framework-neutral single map & 3D exterior renderer shared by:
// - React components (@islegrid/maps/react)
// - Shadow-DOM web components (<islegrid-venue-map>, <islegrid-map>)
// - Optional iframe embed route (/embed/venue)
// Browser-only: never ships synthetic/fictional fixtures or server API keys.

import {
  assertNoUrlSecrets,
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
  type VenueInfoPoint,
  type VenueLayoutResponseV1,
  type VenuePluginError,
  type VenuePluginStatus,
  type VenueViewerMode,
} from '@islegrid/sdk';

export interface IsleGridMapOptions extends MapQuery {
  container: HTMLElement;
  /** Public API base URL or same-origin proxy. Never pass an API key to browser code. */
  apiBaseUrl?: string;
  /** Pre-built client (e.g. with a custom fetcher). Takes precedence over apiBaseUrl. */
  client?: IsleGridClient;
  /** Optional short-lived scoped embed token (sent via Authorization header, never URL). */
  embedToken?: string;
  /** Optional async callback returning the active short-lived scoped embed token. */
  getEmbedToken?: () =>
    string | null | undefined | Promise<string | null | undefined>;
  /** Permitted/enabled map layers. Server-side authorization remains authoritative. */
  layers?: readonly MapLayerKey[];
  /** Alias for `layers` matching the host plugin contract. */
  permittedLayers?: readonly MapLayerKey[];
  theme?: ThemeName | Partial<MapTheme>;
  /** Explicit container height (CSS length or pixels). */
  height?: number | string;
  /** BCP 47 language/locale tag (e.g. 'en-JM', 'es', 'fr'). */
  language?: string;
  /** Preferred view mode ('2d' or '3d' exterior extrusion). */
  mode?: VenueViewerMode;
  /** Optional MapLibre style URL/object for a basemap; default is a tile-free background. */
  basemapStyle?: unknown;
  showLegend?: boolean;
  interactive?: boolean;
  /** URL of the MapLibre worker bundle; see configureIsleGridMaps. */
  workerUrl?: string;
  onLayerState?: (states: Partial<Record<MapLayerKey, LayerState>>) => void;
  onStatusChange?: (status: VenuePluginStatus) => void;
  onModeChange?: (mode: VenueViewerMode) => void;
  onSelectFeature?: (feature: VenueInfoPoint | null) => void;
  onError?: (error: VenuePluginError) => void;
}

let defaultWorkerUrl: string | undefined;

export function configureIsleGridMaps(config: { workerUrl?: string }): void {
  defaultWorkerUrl = config.workerUrl;
}

export interface IsleGridMapHandle {
  readonly states: Partial<Record<MapLayerKey, LayerState>>;
  readonly mode: VenueViewerMode;
  setToken(token: string | null | undefined): void;
  setMode(mode: VenueViewerMode): void;
  update(
    query: Partial<MapQuery> & {
      layers?: readonly MapLayerKey[];
      permittedLayers?: readonly MapLayerKey[];
      mode?: VenueViewerMode;
      language?: string;
      theme?: ThemeName | Partial<MapTheme>;
    },
  ): Promise<void>;
  destroy(): void;
}

const CARIBBEAN_BOUNDS: Bounds = [-86, 9.5, -58.5, 27.5];

interface UiCopy {
  loading: string;
  noData: string;
  restricted: string;
  unavailable: string;
  credit: string;
  estimated3dNote: string;
  mode2d: string;
  mode3d: string;
  labels: Record<MapLayerKey, string>;
}

const COPY_BY_LANG: Record<string, UiCopy> = {
  en: {
    loading: 'Loading…',
    noData: 'No data available',
    restricted: 'Restricted (authorized proxy or scoped token required)',
    unavailable: 'Unavailable from API',
    credit: 'Data: ISLE GRID API · verified source-backed records',
    estimated3dNote:
      '3D exterior heights estimated by building type (illustrative only; interiors unavailable)',
    mode2d: '2D Plan',
    mode3d: '3D Exterior',
    labels: {
      venues: 'Venues',
      events: 'Events',
      'event-heatmap': 'Event listing density',
      hotspots: 'Analytics hotspots',
      'carnival-routes': 'Carnival routes',
      parking: 'Parking',
      'foot-traffic': 'Aggregated mobility',
      gates: 'Gate aggregates',
    },
  },
  es: {
    loading: 'Cargando…',
    noData: 'Sin datos disponibles',
    restricted: 'Restringido (requiere proxy autorizado o token)',
    unavailable: 'No disponible en la API',
    credit: 'Datos: API ISLE GRID · registros verificados con fuente',
    estimated3dNote:
      'Alturas 3D exteriores estimadas por tipo de edificio (solo ilustrativo; interiores no disponibles)',
    mode2d: 'Plano 2D',
    mode3d: 'Exterior 3D',
    labels: {
      venues: 'Recintos',
      events: 'Eventos',
      'event-heatmap': 'Densidad de eventos',
      hotspots: 'Zonas activas',
      'carnival-routes': 'Rutas de carnaval',
      parking: 'Estacionamiento',
      'foot-traffic': 'Movilidad agregada',
      gates: 'Accesos agregados',
    },
  },
  fr: {
    loading: 'Chargement…',
    noData: 'Aucune donnée disponible',
    restricted: 'Accès restreint (proxy autorisé ou jeton requis)',
    unavailable: 'Indisponible depuis l’API',
    credit: 'Données : API ISLE GRID · sources vérifiées',
    estimated3dNote:
      'Hauteurs 3D extérieures estimées par type de bâtiment (illustratif ; intérieurs indisponibles)',
    mode2d: 'Plan 2D',
    mode3d: 'Extérieur 3D',
    labels: {
      venues: 'Lieux',
      events: 'Événements',
      'event-heatmap': 'Densité d’événements',
      hotspots: 'Zones d’activité',
      'carnival-routes': 'Parcours de carnaval',
      parking: 'Stationnement',
      'foot-traffic': 'Mobilité agrégée',
      gates: 'Flux aux portes',
    },
  },
};

function resolveCopy(language?: string): UiCopy {
  const code = (language ?? 'en-JM').toLowerCase().split('-')[0] ?? 'en';
  return COPY_BY_LANG[code] ?? COPY_BY_LANG['en']!;
}

function describe(state: LayerState | undefined, copy: UiCopy): string {
  if (!state || state.status === 'loading') return copy.loading;
  switch (state.status) {
    case 'ready':
      return `${state.features} mapped${state.unmapped ? `, ${state.unmapped} without location` : ''} · ${state.dataKind}`;
    case 'empty':
      return copy.noData;
    case 'restricted':
      return copy.restricted;
    case 'unavailable':
      return copy.unavailable;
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
        'circle-opacity': 0.92,
      },
    },
  ];
}

function applyThemeVars(el: HTMLElement, theme: MapTheme): void {
  el.style.setProperty('--ig-bg', theme.background);
  el.style.setProperty('--ig-text', theme.text);
  el.style.setProperty('--ig-muted', theme.muted);
  el.style.setProperty('--ig-primary', theme.primary);
  el.style.setProperty('--ig-secondary', theme.secondary);
  el.style.setProperty('--ig-border', `${theme.muted}55`);
}

function extent(results: LayerResult[]): Bounds | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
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
    } else if (Array.isArray(c)) {
      c.forEach(visit);
    }
  };
  for (const r of results) {
    for (const f of r.data.features) visit(f.geometry?.coordinates);
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

export async function mountIsleGridMap(
  options: IsleGridMapOptions,
): Promise<IsleGridMapHandle> {
  if (options.apiBaseUrl) assertNoUrlSecrets(options.apiBaseUrl);
  const { container } = options;
  let theme = resolveTheme(options.theme);
  let copy = resolveCopy(options.language);
  let activeMode: VenueViewerMode = options.mode ?? '3d';
  let has3dExterior = false;

  const client =
    options.client ??
    createIsleGridClient({
      baseUrl: options.apiBaseUrl ?? '',
      embedToken: options.embedToken,
      getEmbedToken: options.getEmbedToken,
    });

  let query: MapQuery = {
    country: options.country,
    bounds: options.bounds,
    venueId: options.venueId,
    eventId: options.eventId,
    layoutVersion: options.layoutVersion,
    datasetId: options.datasetId,
    dateFrom: options.dateFrom,
    dateTo: options.dateTo,
    category: options.category,
    year: options.year,
  };

  const initialLayers = options.permittedLayers ?? options.layers ?? ['venues'];
  let layers = initialLayers.filter((k) => MAP_LAYER_KEYS.includes(k));
  const states: Partial<Record<MapLayerKey, LayerState>> = {};

  const root = document.createElement('div');
  root.className = 'ig-embed-root';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'ISLE GRID venue map');
  if (options.height !== undefined) {
    root.style.height =
      typeof options.height === 'number'
        ? `${options.height}px`
        : options.height;
  }
  applyThemeVars(root, theme);

  const mapEl = document.createElement('div');
  mapEl.className = 'ig-embed-canvas';

  const toolbar = document.createElement('div');
  toolbar.className = 'ig-embed-toolbar';
  const btn2d = document.createElement('button');
  btn2d.type = 'button';
  btn2d.className = 'ig-embed-btn';
  const btn3d = document.createElement('button');
  btn3d.type = 'button';
  btn3d.className = 'ig-embed-btn';
  toolbar.append(btn2d, btn3d);

  const legend = document.createElement('div');
  legend.className = 'ig-embed-legend';
  legend.setAttribute('aria-live', 'polite');

  root.append(mapEl, toolbar, legend);
  container.replaceChildren(root);

  const syncToolbar = () => {
    toolbar.style.display = has3dExterior ? 'flex' : 'none';
    btn2d.textContent = copy.mode2d;
    btn3d.textContent = copy.mode3d;
    btn2d.setAttribute('aria-pressed', String(activeMode === '2d'));
    btn3d.setAttribute('aria-pressed', String(activeMode !== '2d'));
  };

  const renderLegend = () => {
    syncToolbar();
    legend.replaceChildren();
    if (options.showLegend === false) {
      legend.style.display = 'none';
      options.onLayerState?.({ ...states });
      return;
    }
    legend.style.display = 'block';
    for (const key of layers) {
      const row = document.createElement('div');
      row.textContent = `${copy.labels[key]}: ${describe(states[key], copy)}`;
      legend.append(row);
    }
    if (has3dExterior) {
      const note = document.createElement('div');
      note.className = 'ig-embed-credit';
      note.textContent = copy.estimated3dNote;
      legend.append(note);
    }
    const credit = document.createElement('div');
    credit.className = 'ig-embed-credit';
    credit.textContent = copy.credit;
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
    options.onStatusChange?.('error');
    options.onError?.({
      code: 'maplibre_load_failed',
      message: String(error),
    });
    renderLegend();
    return {
      states,
      get mode() {
        return activeMode;
      },
      setToken(token) {
        client.setEmbedToken(token);
      },
      setMode(next) {
        activeMode = next;
        syncToolbar();
      },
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
    pitch: activeMode === '3d' ? 45 : 0,
    interactive: options.interactive !== false,
    attributionControl: false,
  });
  map.addControl(
    new maplibre.NavigationControl({ showCompass: true }),
    'top-right',
  );
  const ready = new Promise<void>((resolve) =>
    map.once('load', () => resolve()),
  );
  let controller: AbortController | null = null;

  const setModeInternal = (next: VenueViewerMode) => {
    activeMode = next;
    map.easeTo({
      pitch: next === '3d' ? 50 : 0,
      bearing: next === '3d' ? -18 : 0,
      duration: 280,
    });
    syncToolbar();
    options.onModeChange?.(next);
  };

  btn2d.addEventListener('click', () => setModeInternal('2d'));
  btn3d.addEventListener('click', () => setModeInternal('3d'));

  async function load(): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    options.onStatusChange?.('loading');
    has3dExterior = false;
    for (const key of layers) states[key] = { status: 'loading' };
    renderLegend();

    const [results, layoutResp] = await Promise.all([
      Promise.all(
        layers.map((key) =>
          fetchLayer(client, key, query, signal).catch(() => null),
        ),
      ),
      query.venueId
        ? client
            .getVenueLayout(query.venueId, {
              eventId: query.eventId,
              layoutVersion: query.layoutVersion,
              signal,
            })
            .catch(
              (err: { status?: number; code?: string; message?: string }) => {
                if (signal.aborted) return null;
                if (err.status === 401 || err.status === 403) {
                  options.onStatusChange?.('restricted');
                  options.onError?.({
                    code: err.code ?? 'restricted',
                    message: err.message ?? 'Venue access restricted',
                  });
                }
                return null;
              },
            )
        : Promise.resolve(null),
    ]);

    if (signal.aborted) return;
    await ready;

    // Clean previous layers/sources including 3D exterior layer.
    for (const id of ['ig-exterior-3d-extrusion', 'ig-exterior-3d-outline']) {
      if (map.getLayer(id)) map.removeLayer(id);
    }
    if (map.getSource('ig-exterior-3d')) map.removeSource('ig-exterior-3d');

    for (const key of MAP_LAYER_KEYS) {
      for (const spec of layerSpecs(key, theme)) {
        if (map.getLayer(spec.id)) map.removeLayer(spec.id);
      }
      if (map.getSource(`ig-${key}`)) map.removeSource(`ig-${key}`);
    }

    const loaded = results.filter((r): r is LayerResult => r !== null);
    for (const result of loaded) {
      states[result.key] = result.state;
      map.addSource(`ig-${result.key}`, {
        type: 'geojson',
        data: result.data as never,
      });
      for (const spec of layerSpecs(result.key, theme)) {
        map.addLayer(spec as never);
      }
    }

    // Render real OSM 3D exterior buildings on the exact same MapLibre instance when available.
    const layout = layoutResp as VenueLayoutResponseV1 | null;
    const buildings = layout?.local_geometry?.buildings ?? [];
    if (
      layout &&
      layout.availability?.status === 'available' &&
      buildings.length > 0
    ) {
      has3dExterior = true;
      map.addSource('ig-exterior-3d', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: buildings,
        } as never,
      });
      map.addLayer({
        id: 'ig-exterior-3d-extrusion',
        type: 'fill-extrusion',
        source: 'ig-exterior-3d',
        paint: {
          'fill-extrusion-color': [
            'case',
            ['==', ['get', 'is_venue_footprint'], true],
            theme.primary,
            theme.secondary,
          ],
          'fill-extrusion-height': ['coalesce', ['get', 'height_m'], 6],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.85,
        },
      } as never);
      if (layout.geo_anchor) {
        map.jumpTo({
          center: [layout.geo_anchor.longitude, layout.geo_anchor.latitude],
          zoom: 16.5,
          pitch: activeMode === '3d' ? 50 : 0,
          bearing: activeMode === '3d' ? -18 : 0,
        });
      }
    } else {
      const box = query.bounds ?? extent(loaded);
      if (box) {
        map.fitBounds(box as [number, number, number, number], {
          padding: 40,
          maxZoom: 15,
          duration: 0,
        });
      }
    }

    const anyRestricted = Object.values(states).some(
      (s) => s?.status === 'restricted',
    );
    const anyReady =
      has3dExterior || Object.values(states).some((s) => s?.status === 'ready');
    if (anyReady) options.onStatusChange?.('ready');
    else if (anyRestricted) options.onStatusChange?.('restricted');
    else options.onStatusChange?.('unavailable');

    renderLegend();
  }

  map.on('click', (event) => {
    const hit = map.queryRenderedFeatures(event.point)[0];
    if (!hit?.properties) {
      options.onSelectFeature?.(null);
      return;
    }
    const p = hit.properties as Record<string, unknown>;
    const title = String(p.name ?? p.building ?? 'Venue feature');
    const subtitle = String(
      p.category ?? p.height_source ?? p.verification_label ?? '',
    );
    options.onSelectFeature?.({
      id: String(p.venue_id ?? p.osm_id ?? title),
      layer: 'footprint',
      title,
      subtitle,
      coordinates: [event.lngLat.lng, event.lngLat.lat],
      details: Object.entries(p)
        .filter(
          ([, v]) => v !== null && v !== undefined && typeof v !== 'object',
        )
        .slice(0, 6)
        .map(([k, v]) => ({ label: k, value: String(v) })),
    });
    const el = document.createElement('div');
    el.style.cssText = 'font:12px system-ui;color:#111;max-width:240px';
    el.textContent = [
      p.name,
      p.category,
      p.height_m && `est. height: ${String(p.height_m)}m`,
      p.verification_label,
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
    get mode() {
      return activeMode;
    },
    setToken(token) {
      client.setEmbedToken(token);
      void load();
    },
    setMode(next) {
      setModeInternal(next);
    },
    async update(next) {
      const nextLayers = next.permittedLayers ?? next.layers;
      if (nextLayers) {
        layers = nextLayers.filter((k) => MAP_LAYER_KEYS.includes(k));
      }
      if (next.language) copy = resolveCopy(next.language);
      if (next.theme) {
        theme = resolveTheme(next.theme);
        applyThemeVars(root, theme);
      }
      if (next.mode) activeMode = next.mode;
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
