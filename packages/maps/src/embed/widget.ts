// <islegrid-map> custom element: a framework-neutral embeddable widget.
//
//   <islegrid-map api-base-url="/islegrid-api" country="JM" layers="venues,events"
//                 theme="jamaicahub" bounds="-77,17.9,-76.7,18.1"></islegrid-map>
//
// Attributes: api-base-url, country, layers (comma list), theme (preset name or JSON colours),
// venue-id, dataset-id, bounds (west,south,east,north), date-from, date-to, year.

import { MAP_LAYER_KEYS, type Bounds, type MapLayerKey } from '@islegrid/sdk';
import {
  mountIsleGridMap,
  type IsleGridMapHandle,
  type IsleGridMapOptions,
} from './core';

const ATTRIBUTES = [
  'api-base-url',
  'country',
  'layers',
  'theme',
  'venue-id',
  'dataset-id',
  'bounds',
  'date-from',
  'date-to',
  'year',
] as const;

export function parseWidgetAttributes(get: (name: string) => string | null) {
  const layers = (get('layers') ?? 'venues')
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
  return {
    apiBaseUrl: get('api-base-url') ?? '',
    country: get('country') ?? undefined,
    venueId: get('venue-id') ?? undefined,
    datasetId: get('dataset-id') ?? undefined,
    dateFrom: get('date-from') ?? undefined,
    dateTo: get('date-to') ?? undefined,
    year: year ? Number(year) : undefined,
    layers,
    bounds,
    theme,
  };
}

export function defineIsleGridMapElement(tagName = 'islegrid-map'): void {
  if (typeof customElements === 'undefined' || customElements.get(tagName))
    return;
  class IsleGridMapElement extends HTMLElement {
    static observedAttributes = [...ATTRIBUTES];
    private handle: IsleGridMapHandle | null = null;
    private pending = false;

    connectedCallback() {
      this.style.display ||= 'block';
      void this.remount();
    }
    disconnectedCallback() {
      this.handle?.destroy();
      this.handle = null;
    }
    attributeChangedCallback() {
      if (this.isConnected) void this.remount();
    }
    private async remount() {
      if (this.pending) return;
      this.pending = true;
      await Promise.resolve(); // batch attribute changes in the same task
      this.pending = false;
      this.handle?.destroy();
      const options = parseWidgetAttributes((n) => this.getAttribute(n));
      this.handle = await mountIsleGridMap({
        container: this,
        ...options,
        onLayerState: (states) =>
          this.dispatchEvent(
            new CustomEvent('islegrid:state', { detail: states }),
          ),
      });
    }
  }
  customElements.define(tagName, IsleGridMapElement);
}
