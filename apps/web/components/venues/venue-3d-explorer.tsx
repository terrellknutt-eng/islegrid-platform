'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  createSpatialV1Client,
  type V1CollectionResponse,
  type V1VenueRecord,
} from '@islegrid/sdk';
import { CollapsiblePanel } from '@/components/collapsible-panel';
import { API_BASE_URL } from '@/lib/api-config';
import {
  IsometricVenueMap,
  type HeatmapFeatureCollection,
  type IsometricBrandPreset,
  type VenueLayoutV1Payload,
} from './isometric-venue-map';

function isValidPreset(val: string | null): val is IsometricBrandPreset {
  return (
    val === 'islegrid-light' ||
    val === 'islegrid-dark' ||
    val === 'jamaicahub' ||
    val === 'custom'
  );
}

export function Venue3DExplorer() {
  const client = useMemo(() => createSpatialV1Client(API_BASE_URL), []);

  const [venues, setVenues] = useState<V1VenueRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [selectedVenueId, setSelectedVenueId] = useState<string>('');
  const [layoutLoading, setLayoutLoading] = useState(false);
  const [layout, setLayout] = useState<VenueLayoutV1Payload | null>(null);
  const [heatmapData, setHeatmapData] =
    useState<HeatmapFeatureCollection | null>(null);

  const [brandPreset, setBrandPreset] =
    useState<IsometricBrandPreset>('islegrid-light');
  const [customBrandName, setCustomBrandName] = useState('CaribbeanHub');
  const [customAccent, setCustomAccent] = useState('#2563eb');

  // Load approved/source-backed venues and optional heatmap layer from /v1 API.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadInitial() {
      try {
        const res = (await client.listVenues({
          format: 'json',
          limit: 100,
          signal: controller.signal,
        })) as V1CollectionResponse<V1VenueRecord>;
        if (!active || controller.signal.aborted) return;

        const rows = Array.isArray(res.items) ? res.items : [];
        setVenues(rows);
        setListError(null);

        const params = new URLSearchParams(window.location.search);
        const urlTheme = params.get('theme');
        if (isValidPreset(urlTheme)) setBrandPreset(urlTheme);

        if (rows.length > 0) {
          const urlId = params.get('venueId');
          const match = rows.find((v) => v.venue_id === urlId);
          const first3d = rows.find((v) => v.has_3d_exterior);
          setSelectedVenueId(
            match
              ? match.venue_id
              : (first3d?.venue_id ?? rows[0]?.venue_id ?? ''),
          );
        }

        // Opportunistically fetch hotspot heatmap layer; gracefully omit if unavailable.
        try {
          const hs = await fetch(
            `${API_BASE_URL.replace(/\/+$/, '')}/v1/analytics/hotspots?format=geojson&limit=200`,
            { signal: controller.signal },
          );
          if (hs.ok && active) {
            const fc = (await hs.json()) as HeatmapFeatureCollection & {
              status?: string;
            };
            if (
              fc.status !== 'unavailable' &&
              Array.isArray(fc.features) &&
              fc.features.length > 0
            ) {
              setHeatmapData(fc);
            }
          }
        } catch {
          // Heatmap is optional; hide gracefully when unavailable.
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setListError(
          err instanceof Error
            ? err.message
            : 'Unable to load venues from /v1/venues.',
        );
      } finally {
        if (active && !controller.signal.aborted) setLoadingList(false);
      }
    }

    void loadInitial();
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, reloadSeq]);

  // Fetch 3D exterior footprints for the selected venue.
  useEffect(() => {
    if (!selectedVenueId) return;
    const controller = new AbortController();
    let active = true;

    async function fetchLayout() {
      try {
        const res = await fetch(
          `${API_BASE_URL.replace(/\/+$/, '')}/v1/venues/${encodeURIComponent(selectedVenueId)}/layout`,
          { signal: controller.signal },
        );
        if (!active || controller.signal.aborted) return;
        if (!res.ok) {
          setLayout(null);
          return;
        }
        const payload = (await res.json()) as VenueLayoutV1Payload;
        if (payload && payload.geo_anchor && payload.local_geometry) {
          setLayout(payload);
        } else {
          setLayout(null);
        }
      } catch {
        if (active && !controller.signal.aborted) setLayout(null);
      } finally {
        if (active && !controller.signal.aborted) setLayoutLoading(false);
      }
    }

    void fetchLayout();
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedVenueId]);

  const handleSelectVenue = (nextId: string) => {
    setLayoutLoading(true);
    setSelectedVenueId(nextId);
    const url = new URL(window.location.href);
    url.searchParams.set('venueId', nextId);
    window.history.replaceState(null, '', url.toString());
  };

  const handleBrandChange = (preset: IsometricBrandPreset) => {
    setBrandPreset(preset);
    const url = new URL(window.location.href);
    url.searchParams.set('theme', preset);
    window.history.replaceState(null, '', url.toString());
  };

  const activeVenue = useMemo(
    () => venues.find((v) => v.venue_id === selectedVenueId) ?? null,
    [venues, selectedVenueId],
  );

  if (loadingList) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-[68vh] min-h-[520px] items-center justify-center border border-white/12 bg-white/[0.02]"
      >
        <p className="font-mono text-xs text-neutral-400">
          Loading verified Jamaican venue geometry…
        </p>
      </div>
    );
  }

  if (listError) {
    return (
      <div
        role="alert"
        className="border border-white/20 bg-black p-8 text-white"
      >
        <p className="eyebrow text-neutral-400">Spatial API unavailable</p>
        <h2 className="mt-2 text-lg font-medium">
          Unable to connect to {API_BASE_URL}/v1/venues
        </h2>
        <p className="mt-2 font-mono text-xs text-neutral-400">{listError}</p>
        <button
          type="button"
          onClick={() => {
            setLoadingList(true);
            setReloadSeq((n) => n + 1);
          }}
          className="btn btn-light mt-6"
        >
          Retry connection
        </button>
      </div>
    );
  }

  if (venues.length === 0) {
    return (
      <div className="border border-white/15 bg-black p-8 text-neutral-300">
        <p className="eyebrow text-neutral-500">No published venues</p>
        <h2 className="mt-2 text-lg font-medium text-white">
          No source-backed venue exteriors are currently served by the API.
        </h2>
        <p className="mt-2 max-w-xl text-sm text-neutral-400">
          Ensure the local FastAPI server is running against the latest
          <code className="mx-1 text-white">venue-exteriors-3d</code> dataset.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Primary Edge-to-Edge Isometric 3D Map */}
      <IsometricVenueMap
        venues={venues}
        selectedVenueId={selectedVenueId}
        onSelectVenue={handleSelectVenue}
        layout={layout}
        layoutLoading={layoutLoading}
        heatmapData={heatmapData}
        brandPreset={brandPreset}
        onBrandPresetChange={handleBrandChange}
        customBrandName={customBrandName}
        onCustomBrandNameChange={setCustomBrandName}
        customAccent={customAccent}
        onCustomAccentChange={setCustomAccent}
      />

      {/* Restrained, progressive-disclosure site metadata below the map */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <CollapsiblePanel
            title="Site Metadata & Height Disclosure"
            subtitle={
              activeVenue
                ? `${activeVenue.name} · ${activeVenue.parish} · ${layout?.local_geometry.buildings.length ?? 0} OSM footprints`
                : 'Licensed exterior geometry metadata'
            }
          >
            <dl className="grid gap-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                  Source &amp; License
                </dt>
                <dd className="mt-1 text-neutral-200">
                  {layout?.attribution.source ?? 'OpenStreetMap'} ·{' '}
                  {layout?.attribution.license ?? 'ODbL 1.0'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                  Height Methodology
                </dt>
                <dd className="mt-1 text-neutral-200">
                  Observed 2D footprints; heights estimated by building type for
                  architectural illustration.
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                  Anchor (EPSG:4326)
                </dt>
                <dd className="mt-1 font-mono text-neutral-200">
                  {layout
                    ? `${layout.geo_anchor.latitude.toFixed(6)}°N, ${layout.geo_anchor.longitude.toFixed(6)}°E`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                  Verification &amp; Version
                </dt>
                <dd className="mt-1 font-mono text-neutral-200">
                  {layout?.verified_by ?? 'Source-backed'} ·{' '}
                  {layout?.layout_version ?? '—'}
                </dd>
              </div>
            </dl>
          </CollapsiblePanel>
        </div>

        <div className="min-w-0 lg:col-span-5">
          <CollapsiblePanel
            title="Venue Facilities & Client Embed"
            subtitle="Wayfinding readiness · ISLE GRID · JamaicaHub · Custom"
          >
            <div className="space-y-3 text-xs leading-relaxed text-neutral-400">
              <p>
                Event managers can publish verified entrances, restrooms, bars,
                first-aid stations, and parking pins to this venue layout. Once
                approved, they render automatically alongside the 3D buildings,
                dashed venue perimeter, and client-side &ldquo;You are
                here&rdquo; locator.
              </p>
              <p className="border-t border-white/10 pt-2.5 text-[11px] text-neutral-500">
                Switch presets in the top-left bar to preview ISLE GRID light
                architectural, dark monochrome, JamaicaHub, or a custom client
                brand color.
              </p>
            </div>
          </CollapsiblePanel>
        </div>
      </div>
    </div>
  );
}
