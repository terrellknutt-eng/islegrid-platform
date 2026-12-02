import 'maplibre-gl/dist/maplibre-gl.css';
import '@islegrid/maps/styles.css';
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
// Real auto_verified Jamaica venue with observed OSM 3D exterior footprints (Montego Bay Convention Centre).
const REAL_VENUE_ID = '684fc404-9f72-5f1b-8989-c9776dac642b';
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
        'VenueMap (Montego Bay Convention Centre · custom brand colours)',
        <VenueMap
          apiBaseUrl={api}
          venueId={REAL_VENUE_ID}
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
        'VenueLayout3D (Montego Bay Convention Centre · OSM 3D exterior)',
        <VenueLayout3D apiBaseUrl={api} venueId={REAL_VENUE_ID} />,
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
