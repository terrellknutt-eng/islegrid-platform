'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  createSpatialV1Client,
  type V1CollectionResponse,
  type V1VenueRecord,
  type VenueLayoutInput,
  type VenueLayoutResponseV1,
} from '@islegrid/sdk';
import { API_BASE_URL } from '@/lib/api-config';

const VenueLayoutViewer = dynamic(
  () => import('./venue-layout-viewer').then((m) => m.VenueLayoutViewer),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="h-[440px] border border-white/12 bg-neutral-950 motion-safe:animate-pulse"
      />
    ),
  },
);

const VenueExterior3DMap = dynamic(
  () => import('./venue-exterior-3d-map').then((m) => m.VenueExterior3DMap),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="h-[440px] border border-white/12 bg-neutral-950 motion-safe:animate-pulse"
      />
    ),
  },
);

function isVenueLayoutInput(
  raw: Record<string, unknown> | null | undefined,
): raw is Record<string, unknown> & VenueLayoutInput {
  return (
    Boolean(raw) &&
    typeof raw?.id === 'string' &&
    Array.isArray(raw?.buildings) &&
    Array.isArray(raw?.zones)
  );
}

export function Venue3DExplorer() {
  const client = useMemo(() => createSpatialV1Client(API_BASE_URL), []);

  const [venues, setVenues] = useState<V1VenueRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [search, setSearch] = useState('');
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);

  const [layoutLoading, setLayoutLoading] = useState(false);
  const [verifiedLayout, setVerifiedLayout] = useState<VenueLayoutInput | null>(
    null,
  );
  const [exteriorLayout, setExteriorLayout] =
    useState<VenueLayoutResponseV1 | null>(null);
  const [layoutNotice, setLayoutNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function fetchVenues() {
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
        if (rows.length > 0) {
          const urlId = new URLSearchParams(window.location.search).get(
            'venueId',
          );
          const match = rows.find((v) => v.venue_id === urlId);
          setSelectedVenueId(
            match ? match.venue_id : (rows[0]?.venue_id ?? null),
          );
        } else {
          setSelectedVenueId(null);
          if (res.reason) setLayoutNotice(res.reason);
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setListError(
          err instanceof Error
            ? err.message
            : 'Unable to query approved venues from /v1/venues.',
        );
      } finally {
        if (active && !controller.signal.aborted) setLoadingList(false);
      }
    }

    void fetchVenues();
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, reloadSeq]);

  useEffect(() => {
    if (!selectedVenueId) return;
    const controller = new AbortController();
    let active = true;

    async function fetchLayout() {
      try {
        const res = await client.getVenueLayout(
          selectedVenueId!,
          controller.signal,
        );
        if (!active || controller.signal.aborted) return;
        const legacy = 'item' in res ? res : null;
        const v1Layout = 'contract_version' in res ? res : null;
        if (
          v1Layout &&
          v1Layout.availability.status === 'available' &&
          (v1Layout.local_geometry?.buildings?.length ?? 0) > 0
        ) {
          setExteriorLayout(v1Layout);
          setVerifiedLayout(null);
          setLayoutNotice(null);
        } else if (
          legacy &&
          legacy.status !== 'unavailable' &&
          isVenueLayoutInput(legacy.item)
        ) {
          setVerifiedLayout(legacy.item);
          setExteriorLayout(null);
          setLayoutNotice(null);
        } else {
          setVerifiedLayout(null);
          setExteriorLayout(null);
          const note =
            v1Layout?.availability.reason ??
            legacy?.reason ??
            (typeof legacy?.item?.note === 'string'
              ? legacy.item.note
              : 'No 3D exterior or operator-approved interior plan is published for this venue yet.');
          setLayoutNotice(note);
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setVerifiedLayout(null);
        setExteriorLayout(null);
        setLayoutNotice(
          err instanceof Error
            ? err.message
            : 'Verified 3D venue layout is currently unavailable for this venue.',
        );
      } finally {
        if (active && !controller.signal.aborted) setLayoutLoading(false);
      }
    }

    void fetchLayout();
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, selectedVenueId]);

  const filteredVenues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return venues;
    return venues.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.parish.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.venue_id.toLowerCase().includes(q),
    );
  }, [venues, search]);

  const selectedVenue = useMemo(
    () => venues.find((v) => v.venue_id === selectedVenueId) ?? null,
    [venues, selectedVenueId],
  );

  const handleSelectVenue = (id: string) => {
    setLayoutLoading(true);
    setVerifiedLayout(null);
    setExteriorLayout(null);
    setLayoutNotice(null);
    setSelectedVenueId(id);
    const url = new URL(window.location.href);
    url.searchParams.set('venueId', id);
    window.history.replaceState(null, '', url.toString());
  };

  if (loadingList) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border border-white/12 bg-black p-8"
      >
        <div className="h-4 w-56 animate-pulse bg-white/10" />
        <p className="mt-3 font-mono text-xs text-neutral-500">
          Querying approved venues from {API_BASE_URL}/v1/venues…
        </p>
      </div>
    );
  }

  if (listError) {
    return (
      <div role="alert" className="border border-white/25 bg-black p-6 sm:p-8">
        <p className="eyebrow text-neutral-400">Spatial API unavailable</p>
        <h2 className="mt-2 text-lg font-medium text-white">
          Unable to load verified venues from /v1/venues
        </h2>
        <p className="mt-2 font-mono text-xs text-neutral-400">{listError}</p>
        <button
          type="button"
          onClick={() => {
            setLoadingList(true);
            setReloadSeq((n) => n + 1);
          }}
          className="btn btn-light mt-5"
        >
          Retry request
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Safety-critical geometry policy banner */}
      <div
        role="note"
        className="border border-white/20 bg-white/[0.03] px-4 py-3 text-xs text-neutral-300"
      >
        <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white">
          Verified geometry policy
        </span>
        Safety-critical venue layouts (building heights, interior zones,
        entrances, capacities, and emergency exits) are displayed only when
        backed by operator-approved, human-verified plans from{' '}
        <code className="text-white">/v1/venues/{'{venue_id}'}/layout</code>.
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Searchable approved venue rail */}
        <aside
          aria-label="Approved venues"
          className="space-y-4 border border-white/12 bg-black p-5 lg:col-span-4"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="eyebrow text-neutral-400">Approved venues</h2>
            <span className="font-mono text-[11px] tabular-nums text-neutral-500">
              {filteredVenues.length} / {venues.length}
            </span>
          </div>

          <div>
            <label htmlFor="venue-3d-search" className="sr-only">
              Search approved venues
            </label>
            <input
              id="venue-3d-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search venue, parish, or ID…"
              className="w-full border border-white/20 bg-black px-3 py-2 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-white focus:outline-none"
            />
          </div>

          {venues.length === 0 ? (
            <div className="border border-white/10 bg-white/[0.02] p-4 text-xs leading-relaxed text-neutral-400">
              <p className="font-medium text-white">
                0 human-verified venues approved
              </p>
              <p className="mt-2">
                Automated venue candidates remain quarantined until a named
                human reviewer confirms coordinates and evidence in the
                verification review workflow.
              </p>
            </div>
          ) : filteredVenues.length === 0 ? (
            <p className="py-4 text-xs text-neutral-500">
              No venues match &ldquo;{search}&rdquo;.
            </p>
          ) : (
            <ul className="max-h-[420px] divide-y divide-white/8 overflow-y-auto">
              {filteredVenues.map((venue) => {
                const active = venue.venue_id === selectedVenueId;
                return (
                  <li key={venue.venue_id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectVenue(venue.venue_id)}
                      className={`w-full py-3 text-left transition-colors ${
                        active
                          ? 'text-white'
                          : 'text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">{venue.name}</p>
                        {venue.has_3d_exterior && (
                          <span className="shrink-0 border border-white/40 px-1.5 py-0.5 font-mono text-[9px] uppercase text-white">
                            3D Ext
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-neutral-500">
                        {venue.parish} · {venue.category} ·{' '}
                        {venue.verification_label ?? venue.data_kind}
                        {typeof venue.verification_confidence === 'number'
                          ? ` (${Math.round(venue.verification_confidence * 100)}%)`
                          : ''}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Main 3D / Unavailable Detail Panel */}
        <section
          aria-label="Venue layout viewer"
          className="border border-white/12 bg-black p-6 lg:col-span-8"
        >
          {layoutLoading ? (
            <div role="status" className="py-12 text-center">
              <p className="font-mono text-xs text-neutral-400">
                Checking verified layout for{' '}
                {selectedVenue?.name ?? selectedVenueId}…
              </p>
            </div>
          ) : exteriorLayout ? (
            <VenueExterior3DMap
              layout={exteriorLayout}
              venueName={selectedVenue?.name ?? selectedVenueId ?? 'Venue'}
            />
          ) : verifiedLayout ? (
            <VenueLayoutViewer
              venue={verifiedLayout}
              theme="islegrid"
              initialMode="3d"
              allowThemeSwitch={true}
            />
          ) : (
            <div className="space-y-6">
              <div className="border-b border-white/12 pb-5">
                <span className="border border-white/25 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-300">
                  3D layout unavailable
                </span>
                <h2 className="mt-3 text-xl font-medium tracking-[-0.02em] text-white">
                  {selectedVenue
                    ? `${selectedVenue.name} — verified 3D floorplan not yet published`
                    : 'No verified 3D venue layouts published yet'}
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-400">
                  {layoutNotice ??
                    'ISLE GRID does not render invented or placeholder 3D building footprints, capacities, or emergency exits for real venues.'}
                </p>
              </div>

              {selectedVenue && (
                <dl className="grid gap-4 border border-white/12 bg-white/[0.02] p-4 sm:grid-cols-3">
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                      Venue ID
                    </dt>
                    <dd className="mt-1 font-mono text-xs text-white">
                      {selectedVenue.venue_id}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                      Parish / Category
                    </dt>
                    <dd className="mt-1 text-xs text-white">
                      {selectedVenue.parish} · {selectedVenue.category}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                      2D Coordinate (EPSG:4326)
                    </dt>
                    <dd className="mt-1 font-mono text-xs text-white">
                      {selectedVenue.longitude !== null &&
                      selectedVenue.latitude !== null
                        ? `${selectedVenue.latitude.toFixed(5)}°N, ${selectedVenue.longitude.toFixed(5)}°E`
                        : 'Unavailable'}
                    </dd>
                  </div>
                </dl>
              )}

              <div>
                <h3 className="eyebrow text-neutral-400">
                  Evidence required to enable 3D layout
                </h3>
                <ol className="mt-3 space-y-2.5 border-t border-white/10 pt-3 text-xs leading-relaxed text-neutral-300">
                  <li>
                    <strong className="text-white">
                      1. Operator-approved floorplan:
                    </strong>{' '}
                    Verified architectural or site plan (GeoJSON, CAD, or glTF)
                    with documented scale, north orientation, and zone
                    boundaries.
                  </li>
                  <li>
                    <strong className="text-white">
                      2. Human-verified coordinates:
                    </strong>{' '}
                    Entrance, footprint, and parking coordinates confirmed
                    against imagery or field survey (`human_verified`).
                  </li>
                  <li>
                    <strong className="text-white">
                      3. Safety &amp; licensing sign-off:
                    </strong>{' '}
                    Documented emergency exit locations, accessibility routes,
                    legal redistribution rights, source URI, and verification
                    date.
                  </li>
                </ol>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
