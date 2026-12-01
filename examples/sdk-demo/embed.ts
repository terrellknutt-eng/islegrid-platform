import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  configureIsleGridMaps,
  defineIsleGridMapElement,
} from '@islegrid/maps/embed';

configureIsleGridMaps({ workerUrl });

// iframe integration: /embed.html?country=JM&layers=venues,events&theme=jamaicahub
defineIsleGridMapElement();
const params = new URLSearchParams(location.search);
const el = document.createElement('islegrid-map');
el.setAttribute('api-base-url', '/islegrid-api');
for (const name of [
  'country',
  'layers',
  'theme',
  'venue-id',
  'dataset-id',
  'bounds',
  'year',
]) {
  const value = params.get(name);
  if (value) el.setAttribute(name, value);
}
el.style.cssText = 'position:fixed;inset:0;';
document.body.append(el);
