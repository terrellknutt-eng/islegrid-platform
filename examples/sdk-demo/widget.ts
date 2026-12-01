import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  configureIsleGridMaps,
  defineIsleGridMapElement,
} from '@islegrid/maps/embed';

configureIsleGridMaps({ workerUrl });

defineIsleGridMapElement();
document.querySelectorAll('islegrid-map').forEach((el) =>
  el.addEventListener('islegrid:state', (event) => {
    const out = document.getElementById(`${el.id}-state`);
    if (out)
      out.textContent = JSON.stringify((event as CustomEvent).detail, null, 1);
  }),
);
