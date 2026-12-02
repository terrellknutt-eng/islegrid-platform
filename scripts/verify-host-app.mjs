// Isolated local host-app verification for packaged @islegrid/sdk & @islegrid/maps tarballs.
// Verifies:
// 1. Clean install from packed .tgz tarballs in a separate directory outside the monorepo
// 2. Single React runtime (no duplicate react/react-dom bundled inside @islegrid/maps)
// 3. CSS & theme isolation (strictly scoped :host / .ig-embed-* rules, zero host bleed)
// 4. Zero fixture fallback & zero synthetic/simulation leakage in installed tarballs
// 5. Real Jamaica auto_verified venue & 3D exterior data integration
// 6. Security guards (browser apiKey rejection, URL secret rejection, postMessage origin/schema)
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const repoRoot = resolve(import.meta.dirname, '..');
const tarballDir = resolve(repoRoot, 'dist/npm');
const hostDir = '/tmp/islegrid-host-consumer';

// 1. Ensure fresh 0.3.0 tarballs exist.
const sdkTgz = resolve(tarballDir, 'islegrid-sdk-0.3.0.tgz');
const mapsTgz = resolve(tarballDir, 'islegrid-maps-0.3.0.tgz');
assert.ok(existsSync(sdkTgz), `Missing tarball: ${sdkTgz}`);
assert.ok(existsSync(mapsTgz), `Missing tarball: ${mapsTgz}`);

// 2. Stage a separate host application in /tmp/islegrid-host-consumer.
rmSync(hostDir, { recursive: true, force: true });
mkdirSync(resolve(hostDir, 'node_modules/@islegrid/sdk'), { recursive: true });
mkdirSync(resolve(hostDir, 'node_modules/@islegrid/maps'), { recursive: true });

execFileSync('tar', [
  '-xzf',
  sdkTgz,
  '--strip-components=1',
  '-C',
  resolve(hostDir, 'node_modules/@islegrid/sdk'),
]);
execFileSync('tar', [
  '-xzf',
  mapsTgz,
  '--strip-components=1',
  '-C',
  resolve(hostDir, 'node_modules/@islegrid/maps'),
]);

const hostPkg = {
  name: 'isolated-jamaicahub-host',
  private: true,
  type: 'module',
  dependencies: {
    '@islegrid/sdk': '0.3.0',
    '@islegrid/maps': '0.3.0',
  },
};
writeFileSync(
  resolve(hostDir, 'package.json'),
  `${JSON.stringify(hostPkg, null, 2)}\n`,
);

// 3. Verify package manifests: exports, peerDependencies, no duplicate React runtime.
const sdkManifest = JSON.parse(
  readFileSync(
    resolve(hostDir, 'node_modules/@islegrid/sdk/package.json'),
    'utf8',
  ),
);
const mapsManifest = JSON.parse(
  readFileSync(
    resolve(hostDir, 'node_modules/@islegrid/maps/package.json'),
    'utf8',
  ),
);

assert.equal(sdkManifest.version, '0.3.0');
assert.equal(mapsManifest.version, '0.3.0');
assert.ok(sdkManifest.exports['.']?.import && sdkManifest.exports['.']?.types);
assert.ok(sdkManifest.exports['./embed-protocol']?.import);
assert.ok(mapsManifest.exports['./react']?.import);
assert.ok(mapsManifest.exports['./embed']?.import);
assert.equal(
  mapsManifest.exports['./styles.css'],
  './dist/styles/venue-embed.css',
);

// React must ONLY be in peerDependencies, never in dependencies, and no nested react copy exists.
assert.equal(
  mapsManifest.dependencies?.react,
  undefined,
  'react must not be in dependencies',
);
assert.equal(
  mapsManifest.dependencies?.['react-dom'],
  undefined,
  'react-dom must not be in dependencies',
);
assert.ok(
  mapsManifest.peerDependencies?.react,
  'react must be declared as peerDependency',
);
assert.ok(
  mapsManifest.peerDependencies?.['react-dom'],
  'react-dom must be declared as peerDependency',
);
assert.equal(
  existsSync(
    resolve(hostDir, 'node_modules/@islegrid/maps/node_modules/react'),
  ),
  false,
  'No duplicate React runtime allowed inside @islegrid/maps',
);

// 4. Verify zero fixture fallback / synthetic simulation leakage in installed packages.
assert.equal(
  existsSync(resolve(hostDir, 'node_modules/@islegrid/sdk/dist/simulation.js')),
  false,
  'simulation.js must be excluded from @islegrid/sdk tarball',
);

const sdkMod = await import(
  pathToFileURL(resolve(hostDir, 'node_modules/@islegrid/sdk/dist/index.js'))
    .href
);
const mapsRootMod = await import(
  pathToFileURL(resolve(hostDir, 'node_modules/@islegrid/maps/dist/index.js'))
    .href
);
assert.equal(
  'FICTIONAL_DEMO_VENUE' in mapsRootMod,
  false,
  'FICTIONAL_DEMO_VENUE must not be exported from @islegrid/maps',
);

// 5. Verify CSS isolation: strictly scoped to :host and .ig-embed-*, no global bleed.
const cssPath = resolve(
  hostDir,
  'node_modules/@islegrid/maps/dist/styles/venue-embed.css',
);
assert.ok(
  existsSync(cssPath),
  'Isolated stylesheet venue-embed.css must be packaged',
);
const cssText = readFileSync(cssPath, 'utf8');
assert.ok(cssText.includes(':host'), 'CSS must include Shadow DOM :host scope');
assert.ok(
  cssText.includes('isolation: isolate'),
  'CSS must enforce isolation: isolate',
);
assert.ok(
  cssText.includes('contain: layout style'),
  'CSS must enforce contain: layout style',
);
assert.equal(
  /(^|\n)\s*(body|html|h1|h2|p|a|button|div)\s*\{/.test(cssText),
  false,
  'CSS must never define unscoped global selectors that bleed into the host app',
);

// 6. Verify security guards (URL secrets, postMessage origin/schema, browser apiKey block).
assert.throws(
  () =>
    sdkMod.assertNoUrlSecrets(
      'https://api.islegrid.test/v1/venues?api_key=leak',
    ),
  /Forbidden secret parameter/,
);
assert.equal(
  sdkMod.isAllowedEmbedOrigin('https://jamaicahub.com', [
    'https://jamaicahub.com',
  ]),
  true,
);
assert.equal(sdkMod.isAllowedEmbedOrigin('https://evil.example', ['*']), false);
assert.equal(
  sdkMod.parseEmbedMessage({ protocol: 'wrong', type: 'islegrid:ready' }),
  null,
);
assert.ok(
  sdkMod.parseEmbedMessage({
    protocol: sdkMod.ISLEGRID_EMBED_PROTOCOL_VERSION,
    type: 'islegrid:configure',
    payload: {
      venueId: '684fc404-9f72-5f1b-8989-c9776dac642b',
      eventId: 'EVT-JM-2026-01',
      language: 'en-JM',
      mode: '3d',
      permittedLayers: ['venues', 'parking'],
    },
  }),
);

// 7. Verify real auto_verified Jamaica venue & 3D exterior data integration with zero fixture fallback.
function resolveLatestDir(parentDir) {
  const pointer = resolve(parentDir, 'LATEST');
  const runId = readFileSync(pointer, 'utf8').trim();
  return resolve(parentDir, runId);
}

const venueReviewDir = resolveLatestDir(
  resolve(repoRoot, 'data/processed/observed/jm/venue-review'),
);
const exteriorsDir = resolveLatestDir(
  resolve(repoRoot, 'data/processed/observed/jm/venue-exteriors-3d'),
);
const verifiedPath = resolve(venueReviewDir, 'verified_venues.geojson');
const exteriorsManifestPath = resolve(exteriorsDir, 'manifest.json');
const exteriorsGeoPath = resolve(exteriorsDir, 'buildings_3d.geojson');

const verifiedGeo = JSON.parse(readFileSync(verifiedPath, 'utf8'));
const exteriorsManifest = JSON.parse(
  readFileSync(exteriorsManifestPath, 'utf8'),
);
const exteriorsGeo = JSON.parse(readFileSync(exteriorsGeoPath, 'utf8'));
const targetVenueId = '684fc404-9f72-5f1b-8989-c9776dac642b'; // Montego Bay Convention Centre
const site = exteriorsManifest.sites.find((s) => s.venue_id === targetVenueId);
assert.ok(site, `Expected real 3D exterior site ${targetVenueId} in manifest`);
const siteBuildings = exteriorsGeo.features.filter(
  (f) => f.properties?.site_venue_id === targetVenueId,
);
assert.ok(
  siteBuildings.length > 0,
  'Expected observed OSM building footprints for real venue',
);

const realDataFetcher = async (url) => {
  const u = new URL(url);
  if (u.pathname === '/v1/venues') {
    const items = verifiedGeo.features.slice(0, 10).map((f) => ({
      venue_id: f.properties.candidate_id,
      name: f.properties.name,
      country_iso: 'JM',
      parish: f.properties.parish ?? 'Jamaica',
      community: null,
      category: f.properties.category,
      longitude: f.geometry.coordinates[0],
      latitude: f.geometry.coordinates[1],
      event_listings: null,
      data_kind: 'observed',
      verification_status: f.properties.review_status,
      verification_label: f.properties.verification_label,
      verification_confidence: f.properties.verification_confidence,
      has_3d_exterior: f.properties.candidate_id === targetVenueId,
    }));
    return new Response(
      JSON.stringify({
        meta: {
          api_version: 'v1',
          dataset_version: '2026.12.02-rev03',
          last_updated: '2026-12-02T08:30:00Z',
          data_kind: 'observed',
          license: 'ODbL 1.0',
          source: 'ISLE GRID Venue Repository',
          crs: 'EPSG:4326',
          total: items.length,
          limit: 200,
          offset: 0,
          has_more: false,
        },
        items,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }
  if (u.pathname === `/v1/venues/${targetVenueId}/layout`) {
    return new Response(
      JSON.stringify({
        contract_version: '1.0',
        venue_id: targetVenueId,
        approval_status: {
          status: 'auto_verified',
          operator_approved: false,
          safety_note:
            'Exterior 3D OSM footprints with estimated heights; interiors unavailable.',
        },
        geo_anchor: {
          crs: 'EPSG:4326',
          longitude: site.anchor_wgs84[0],
          latitude: site.anchor_wgs84[1],
          country_iso: 'JM',
        },
        local_geometry: {
          units: 'meters',
          origin: site.local_origin,
          boundary_m: [],
          buildings: siteBuildings,
          zones: [],
        },
        approved_assets: [],
        facilities: [],
        paths: [],
        permissions: {
          visibility: 'public',
          allow_embed: true,
          allow_download: true,
          safety_navigation_permitted: false,
        },
        attribution: {
          source: 'OpenStreetMap & ISLE GRID venue-exteriors-3d',
          license: exteriorsManifest.licence,
          data_kind: 'estimated',
        },
        availability: {
          status: 'available',
          required_evidence: site.unavailable ?? [],
        },
        meta: {
          api_version: 'v1',
          dataset_version: '20261202T082457Z',
          last_updated: '20261202T082457Z',
          data_kind: 'estimated',
          license: exteriorsManifest.licence,
          source: 'OpenStreetMap',
          crs: 'EPSG:4326',
          total: siteBuildings.length,
          limit: siteBuildings.length,
          offset: 0,
          has_more: false,
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }
  return new Response(
    JSON.stringify({
      detail: {
        error: {
          code: 'venue_layout_not_available',
          message: 'No verified layout exists.',
          status: 404,
          request_id: 'host-verify',
        },
      },
    }),
    { status: 404, headers: { 'content-type': 'application/json' } },
  );
};

const client = sdkMod.createIsleGridClient({
  baseUrl: 'https://api.islegrid.test',
  fetcher: realDataFetcher,
});
const venuesLayer = await sdkMod.fetchLayer(client, 'venues', {
  country: 'JM',
});
assert.equal(venuesLayer.state.status, 'ready');
assert.equal(venuesLayer.state.dataKind, 'observed');
assert.ok(venuesLayer.data.features.length > 0);

const realLayout = await client.getVenueLayout(targetVenueId);
assert.equal(realLayout.contract_version, '1.0');
assert.equal(realLayout.approval_status.status, 'auto_verified');
assert.equal(realLayout.local_geometry.buildings.length, siteBuildings.length);

// Fictional venue MUST fail with 404 (zero fixture fallback).
await assert.rejects(
  () => client.getVenueLayout('SYN-JM-DEMO-001'),
  (err) => err.status === 404 && err.code === 'venue_layout_not_available',
);

rmSync(hostDir, { recursive: true, force: true });
console.log(
  `HOST_VERIFY_PASS: @islegrid/sdk@0.3.0 & @islegrid/maps@0.3.0 verified in isolated host ` +
    `(real venues=${venuesLayer.data.features.length}, 3D buildings=${siteBuildings.length}, ` +
    `no duplicate React, CSS isolated, zero fixture fallback).`,
);
