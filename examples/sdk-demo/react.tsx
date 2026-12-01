import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { createRoot } from 'react-dom/client';
import {
  CarnivalRouteMap,
  EventHeatmap,
  IsleGridMap,
  ParkingMap,
  SpatialAnalyticsMap,
  VenueLayout3D,
  VenueMap,
  configureIsleGridMaps,
} from '@islegrid/maps/react';

configureIsleGridMaps({ workerUrl });

const api = '/islegrid-api';
const section = (title: string, node: React.ReactNode) => (
  <section style={{ marginBottom: 24 }}>
    <h2 style={{ font: '600 14px system-ui' }}>{title}</h2>
    {node}
  </section>
);

function App() {
  return (
    <main
      style={{
        maxWidth: 960,
        margin: '0 auto',
        padding: 16,
        font: '14px system-ui',
      }}
    >
      <h1>ISLE GRID SDK — React components</h1>
      {section(
        'IsleGridMap (JamaicaHub theme)',
        <IsleGridMap
          apiBaseUrl={api}
          country="JM"
          layers={['venues', 'events']}
          theme="jamaicahub"
        />,
      )}
      {section(
        'VenueMap (custom CaribbeanHub-style colours)',
        <VenueMap
          apiBaseUrl={api}
          venueId="SYN-JM-DEMO-001"
          showParking
          theme={{ primary: '#0ea5e9', secondary: '#facc15' }}
        />,
      )}
      {section('EventHeatmap', <EventHeatmap apiBaseUrl={api} country="JM" />)}
      {section(
        'CarnivalRouteMap',
        <CarnivalRouteMap apiBaseUrl={api} country="JM" year={2026} />,
      )}
      {section('ParkingMap', <ParkingMap apiBaseUrl={api} country="JM" />)}
      {section(
        'SpatialAnalyticsMap (hotspots; foot-traffic is restricted)',
        <SpatialAnalyticsMap
          apiBaseUrl={api}
          country="JM"
          metrics={['hotspots', 'foot-traffic']}
        />,
      )}
      {section(
        'VenueLayout3D (2D fallback; pass viewerUrl to embed the hosted 3D viewer)',
        <VenueLayout3D apiBaseUrl={api} venueId="SYN-JM-DEMO-001" />,
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
