// Shadow-DOM isolated framework-neutral custom elements:
//   <islegrid-venue-map venue-id="..." event-id="..." api-base-url="/api/islegrid"
//                       theme="jamaicahub" height="480px" language="en-JM"
//                       permitted-layers="venues,parking" mode="3d"></islegrid-venue-map>
//
// Also registers <islegrid-map> using the exact same single renderer.
// Security: never accepts API keys or embed tokens as HTML attributes; pass short-lived
// scoped tokens via the `.embedToken` JS property only.

import {
  MAP_LAYER_KEYS,
  type Bounds,
  type MapLayerKey,
  type VenueViewerMode,
} from '@islegrid/sdk';
import { VENUE_EMBED_CSS } from '../styles/embed-css';
import {
  mountIsleGridMap,
  type IsleGridMapHandle,
  type IsleGridMapOptions,
} from './core';

const ATTRIBUTES = [
  'api-base-url',
  'country',
  'layers',
  'permitted-layers',
  'theme',
  'height',
  'language',
  'locale',
  'mode',
  'venue-id',
  'event-id',
  'layout-version',
  'dataset-id',
  'bounds',
  'date-from',
  'date-to',
  'year',
  'worker-url',
] as const;

export function parseWidgetAttributes(get: (name: string) => string | null) {
  const rawLayers = get('permitted-layers') ?? get('layers') ?? 'venues';
  const layers = rawLayers
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is MapLayerKey =>
      (MAP_LAYER_KEYS as readonly string[]).includes(s),
    );
  const boundsText = get('bounds');
  const numbers = boundsText?.split(',').map(Number);
  const bounds =
    numbers && numbers.length === 4 && numbers.every(Number.isFinite)
      ? (numbers as unknown as Bounds)
      : undefined;
  const themeText = get('theme') ?? undefined;
  let theme: IsleGridMapOptions['theme'];
  try {
    theme = themeText?.trim().startsWith('{')
      ? JSON.parse(themeText)
      : (themeText as never);
  } catch {
    theme = undefined;
  }
  const year = get('year');
  const rawMode = get('mode');
  const mode: VenueViewerMode | undefined =
    rawMode === '2d' || rawMode === '3d' || rawMode === 'map'
      ? rawMode
      : undefined;

  return {
    apiBaseUrl: get('api-base-url') ?? '',
    country: get('country') ?? undefined,
    venueId: get('venue-id') ?? undefined,
    eventId: get('event-id') ?? undefined,
    layoutVersion: get('layout-version') ?? undefined,
    datasetId: get('dataset-id') ?? undefined,
    dateFrom: get('date-from') ?? undefined,
    dateTo: get('date-to') ?? undefined,
    year: year ? Number(year) : undefined,
    height: get('height') ?? undefined,
    language: get('language') ?? get('locale') ?? undefined,
    workerUrl: get('worker-url') ?? undefined,
    mode,
    layers,
    permittedLayers: layers,
    bounds,
    theme,
  };
}

function createMapElementClass() {
  return class IsleGridMapElement extends HTMLElement {
    static observedAttributes = [...ATTRIBUTES];
    private handle: IsleGridMapHandle | null = null;
    private pending = false;
    private _embedToken: string | undefined;
    private mountRoot: HTMLDivElement;

    constructor() {
      super();
      const shadow = this.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = VENUE_EMBED_CSS;
      this.mountRoot = document.createElement('div');
      this.mountRoot.style.cssText = 'width:100%;height:100%;';
      shadow.append(style, this.mountRoot);
    }

    /** Short-lived scoped embed token (JS property only; never reflected to DOM attributes). */
    set embedToken(token: string | undefined) {
      this._embedToken = token;
      this.handle?.setToken(token);
    }
    get embedToken(): string | undefined {
      return this._embedToken;
    }

    connectedCallback() {
      const h = this.getAttribute('height');
      if (h) this.style.height = /^\d+$/.test(h) ? `${h}px` : h;
      this.style.display ||= 'block';
      void this.remount();
    }

    disconnectedCallback() {
      this.handle?.destroy();
      this.handle = null;
    }

    attributeChangedCallback(
      name: string,
      _oldVal: string | null,
      nextVal: string | null,
    ) {
      if (name === 'height' && nextVal) {
        this.style.height = /^\d+$/.test(nextVal) ? `${nextVal}px` : nextVal;
      }
      if (this.isConnected) void this.remount();
    }

    private async remount() {
      if (this.pending) return;
      this.pending = true;
      await Promise.resolve();
      this.pending = false;
      this.handle?.destroy();
      const options = parseWidgetAttributes((n) => this.getAttribute(n));
      this.handle = await mountIsleGridMap({
        container: this.mountRoot,
        ...options,
        embedToken: this._embedToken,
        onLayerState: (states) =>
          this.dispatchEvent(
            new CustomEvent('islegrid:state', {
              detail: states,
              bubbles: true,
              composed: true,
            }),
          ),
        onStatusChange: (status) =>
          this.dispatchEvent(
            new CustomEvent('islegrid:status', {
              detail: { status },
              bubbles: true,
              composed: true,
            }),
          ),
        onModeChange: (mode) =>
          this.dispatchEvent(
            new CustomEvent('islegrid:mode', {
              detail: { mode },
              bubbles: true,
              composed: true,
            }),
          ),
        onSelectFeature: (feature) =>
          this.dispatchEvent(
            new CustomEvent('islegrid:select', {
              detail: { feature },
              bubbles: true,
              composed: true,
            }),
          ),
        onError: (error) =>
          this.dispatchEvent(
            new CustomEvent('islegrid:error', {
              detail: error,
              bubbles: true,
              composed: true,
            }),
          ),
      });
    }
  };
}

export function defineIsleGridMapElement(tagName = 'islegrid-map'): void {
  if (typeof customElements === 'undefined' || customElements.get(tagName)) {
    return;
  }
  customElements.define(tagName, createMapElementClass());
}

/** Registers the Shadow-DOM isolated `<islegrid-venue-map>` custom element. */
export function defineIsleGridVenueMapElement(
  tagName = 'islegrid-venue-map',
): void {
  defineIsleGridMapElement(tagName);
}
