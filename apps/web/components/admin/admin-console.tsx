'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  ApiHttpError,
  createInternalClient,
  type AuthenticatedUser,
  type CountryDatasetRecord,
  type DataKind,
  type DuplicatePair,
  type InternalPermission,
  type InternalRole,
  type PublishedRelease,
  type QualityReport,
  type UploadBatchResult,
  type VenueRecord,
  type VerificationStatus,
} from '@islegrid/sdk';
import { EXPLORER_COUNTRY_IDS } from '@/lib/explorer/types';
import { getTerritory } from '@/lib/geo/caribbean';
import { PinEditorMap } from './pin-editor-map';

type AdminTab = 'venues' | 'upload' | 'review' | 'datasets' | 'quality';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:8000';

const SUPABASE_AUTH = process.env.NEXT_PUBLIC_INTERNAL_AUTH_MODE === 'supabase';

const TABS: readonly { id: AdminTab; label: string }[] = [
  { id: 'venues', label: 'Venues & Pins' },
  { id: 'upload', label: 'Upload CSV / GeoJSON' },
  { id: 'review', label: 'Review & Duplicates' },
  { id: 'datasets', label: 'Country Datasets' },
  { id: 'quality', label: 'Quality & Publish' },
];

const ROLES: readonly {
  id: InternalRole;
  label: string;
  summary: string;
}[] = [
  {
    id: 'administrator',
    label: 'Administrator',
    summary:
      'Full access: edit venues, upload, review, manage datasets & publish',
  },
  {
    id: 'data_editor',
    label: 'Data Editor',
    summary:
      'Add/edit venues, adjust pins, upload CSV/GeoJSON (cannot approve or publish)',
  },
  {
    id: 'reviewer',
    label: 'Reviewer',
    summary:
      'Review duplicates/evidence, approve/reject candidates (read-only editor)',
  },
];

const SAMPLE_CSV = `name,region,category,longitude,latitude,source_url,evidence_notes
Spanish Town Heritage Square (Fixture),St. Catherine,Entertainment,-76.9544,17.9912,https://example.org/islegrid-fixture/spanish-town-square,Synthetic CSV batch sample
Kingston Harbour North Dock (Fixture),Kingston & St. Andrew,Mobility,-76.7920,17.9691,https://example.org/islegrid-fixture/harbour-north-dock,Proximity duplicate test near VEN-JM-001`;

const SAMPLE_GEOJSON = JSON.stringify(
  {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-77.5071, 18.0417] },
        properties: {
          name: 'Mandeville Civic Hall (Fixture)',
          region: 'Manchester',
          category: 'Civic',
          source_url: 'https://example.org/islegrid-fixture/mandeville-civic',
          evidence_notes: 'Synthetic GeoJSON batch sample',
        },
      },
    ],
  },
  null,
  2,
);

function formatDate(iso: string): string {
  return iso.replace('T', ' ').replace('Z', ' UTC');
}

export function AdminConsole() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const client = useMemo(
    () => createInternalClient(API_BASE_URL, () => token),
    [token],
  );

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>('venues');
  const [dataLoading, setDataLoading] = useState(false);
  const [venues, setVenues] = useState<VenueRecord[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicatePair[]>([]);
  const [datasets, setDatasets] = useState<CountryDatasetRecord[]>([]);
  const [quality, setQuality] = useState<QualityReport | null>(null);
  const [releases, setReleases] = useState<PublishedRelease[]>([]);

  // Venue editor state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<VerificationStatus | 'all'>(
    'all',
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formCountry, setFormCountry] = useState('JAM');
  const [formRegion, setFormRegion] = useState('Kingston & St. Andrew');
  const [formCategory, setFormCategory] = useState('Entertainment');
  const [formSourceUrl, setFormSourceUrl] = useState(
    'https://example.org/islegrid-fixture/new-venue',
  );
  const [formDataKind, setFormDataKind] = useState<DataKind>('synthetic');
  const [formEvidence, setFormEvidence] = useState('');
  const [formCoords, setFormCoords] = useState<[number, number]>([
    -76.7924, 17.9688,
  ]);
  const [savingVenue, setSavingVenue] = useState(false);

  // Upload state
  const [uploadFormat, setUploadFormat] = useState<'csv' | 'geojson'>('csv');
  const [uploadCountry, setUploadCountry] = useState('JAM');
  const [uploadDataKind, setUploadDataKind] = useState<DataKind>('synthetic');
  const [uploadSourceUrl, setUploadSourceUrl] = useState(
    'https://example.org/islegrid-fixture/batch-upload',
  );
  const [uploadContent, setUploadContent] = useState(SAMPLE_CSV);
  const [uploadResult, setUploadResult] = useState<UploadBatchResult | null>(
    null,
  );
  const [uploading, setUploading] = useState(false);

  // Review state
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Publish state
  const [datasetId, setDatasetId] = useState('');
  const [publishCountry, setPublishCountry] = useState('JAM');
  const [publishVersion, setPublishVersion] = useState('0.2.0-fixture');
  const [publishNotes, setPublishNotes] = useState(
    'Approved venue candidates verified against source URLs and boundaries.',
  );
  const [publishing, setPublishing] = useState(false);

  const hasPermission = useCallback(
    (perm: InternalPermission) => Boolean(user?.permissions.includes(perm)),
    [user],
  );

  const refreshAll = useCallback(
    async (overrideToken?: string) => {
      const activeToken = overrideToken ?? token;
      if (!activeToken) return;
      const activeClient = overrideToken
        ? createInternalClient(API_BASE_URL, () => overrideToken)
        : client;
      setDataLoading(true);
      setBannerError(null);
      try {
        const [vList, dList, dsList, qReport, rList] = await Promise.all([
          activeClient.listVenues(),
          activeClient.listDuplicates(),
          activeClient.listDatasets(),
          activeClient.getQualityReport(),
          activeClient.listReleases(),
        ]);
        setVenues(vList);
        setDuplicates(dList);
        setDatasets(dsList);
        setQuality(qReport);
        setReleases(rList);
        return vList;
      } catch (err) {
        setBannerError(
          err instanceof Error
            ? err.message
            : 'Failed to load internal management data.',
        );
      } finally {
        setDataLoading(false);
      }
    },
    [client, token],
  );

  // Populate editor when selecting an existing venue
  const loadVenueIntoEditor = useCallback((v: VenueRecord) => {
    setEditingId(v.id);
    setFormName(v.name);
    setFormCountry(v.country_id);
    setFormRegion(v.region);
    setFormCategory(v.category);
    setFormSourceUrl(v.source_url);
    setFormDataKind(v.data_kind);
    setFormEvidence(v.evidence_notes);
    setFormCoords([v.coordinates[0], v.coordinates[1]]);
  }, []);

  const signInAs = useCallback(
    async (role: InternalRole) => {
      setAuthLoading(true);
      setBannerError(null);
      setBannerNotice(null);
      try {
        const session = SUPABASE_AUTH
          ? await (async () => {
              const response = await fetch(
                `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
                {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    apikey:
                      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
                  },
                  body: JSON.stringify({ email, password }),
                },
              );
              if (!response.ok) throw new Error('Sign-in failed');
              return (await response.json()) as { access_token: string };
            })()
          : await client.createDevSession(role);
        setPassword('');
        const authedClient = createInternalClient(
          API_BASE_URL,
          () => session.access_token,
        );
        // Verify token round-trip with server-side `/internal/auth/me`
        const verified = await authedClient.me();
        setToken(session.access_token);
        setUser(verified);
        setBannerNotice(
          `Authenticated via signed bearer token as ${verified.name}.`,
        );
        const vList = await refreshAll(session.access_token);
        if (vList && vList[0]) loadVenueIntoEditor(vList[0]);
      } catch (err) {
        setToken(null);
        setUser(null);
        setBannerError(
          err instanceof Error
            ? `Authentication failed: ${err.message}`
            : 'Unable to reach ISLE GRID API.',
        );
      } finally {
        setAuthLoading(false);
      }
    },
    [client, refreshAll, loadVenueIntoEditor, email, password],
  );

  const signOut = () => {
    setToken(null);
    setUser(null);
    setVenues([]);
    setDuplicates([]);
    setDatasets([]);
    setQuality(null);
    setReleases([]);
    setBannerNotice('Signed out. Bearer token cleared.');
    setBannerError(null);
  };

  const resetEditorToNew = () => {
    setEditingId(null);
    setFormName('');
    setFormCountry('JAM');
    setFormRegion('Kingston & St. Andrew');
    setFormCategory('Entertainment');
    setFormSourceUrl('https://example.org/islegrid-fixture/new-venue');
    setFormDataKind('synthetic');
    setFormEvidence('');
    setFormCoords([-76.7924, 17.9688]);
  };

  const handleSaveVenue = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingVenue(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      if (editingId) {
        const updated = await client.updateVenue(editingId, {
          name: formName,
          region: formRegion,
          category: formCategory,
          coordinates: formCoords,
          source_url: formSourceUrl,
          evidence_notes: formEvidence,
        });
        setBannerNotice(
          `Updated ${updated.id} (${updated.verification_status}).`,
        );
      } else {
        const created = await client.createVenue({
          dataset_id: datasetId || undefined,
          name: formName,
          country_id: formCountry,
          region: formRegion,
          category: formCategory,
          coordinates: formCoords,
          source_url: formSourceUrl,
          evidence_notes: formEvidence,
          data_kind: formDataKind,
        });
        setEditingId(created.id);
        setBannerNotice(`Created candidate ${created.id} (pending review).`);
      }
      await refreshAll();
    } catch (err) {
      setBannerError(
        err instanceof ApiHttpError
          ? `HTTP ${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Failed to save venue.',
      );
    } finally {
      setSavingVenue(false);
    }
  };

  const handleUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    setUploading(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const result = await client.uploadBatch({
        dataset_id: datasetId || undefined,
        format: uploadFormat,
        country_id: uploadCountry,
        default_source_url: uploadSourceUrl,
        data_kind: uploadDataKind,
        content: uploadContent,
      });
      setUploadResult(result);
      setBannerNotice(
        `Imported ${result.imported_count} candidate(s); ${result.flagged_duplicates} flagged for duplicate review.`,
      );
      await refreshAll();
    } catch (err) {
      setBannerError(
        err instanceof ApiHttpError
          ? `HTTP ${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Upload failed.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleFileInput = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setUploadContent(text);
    if (
      file.name.toLowerCase().endsWith('.json') ||
      file.name.toLowerCase().endsWith('.geojson')
    ) {
      setUploadFormat('geojson');
    } else if (file.name.toLowerCase().endsWith('.csv')) {
      setUploadFormat('csv');
    }
  };

  const handleReview = async (
    venueId: string,
    action: 'approve' | 'reject' | 'mark_duplicate',
  ) => {
    setBannerError(null);
    setBannerNotice(null);
    const notes =
      (reviewNotes[venueId] ?? '').trim() ||
      `Marked as ${action.replace('_', ' ')} during internal review.`;
    try {
      const updated = await client.reviewCandidate(venueId, { action, notes });
      setBannerNotice(
        `${updated.id} updated to ${updated.verification_status}.`,
      );
      await refreshAll();
    } catch (err) {
      setBannerError(
        err instanceof ApiHttpError
          ? `HTTP ${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Review action failed.',
      );
    }
  };

  const handleToggleDatasetMarket = async (ds: CountryDatasetRecord) => {
    setBannerError(null);
    setBannerNotice(null);
    const nextStatus = ds.market_status === 'active' ? 'coming_soon' : 'active';
    try {
      const updated = await client.updateDataset(ds.id, {
        market_status: nextStatus,
      });
      setBannerNotice(
        `Dataset ${updated.id} market status set to ${updated.market_status}.`,
      );
      await refreshAll();
    } catch (err) {
      setBannerError(
        err instanceof ApiHttpError
          ? `HTTP ${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Dataset update failed.',
      );
    }
  };

  const handlePublish = async (event: React.FormEvent) => {
    event.preventDefault();
    setPublishing(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const release = await client.publishRelease({
        country_id: publishCountry,
        version: publishVersion,
        notes: publishNotes,
      });
      setBannerNotice(
        `Published release ${release.version} for ${release.country_id} (${release.approved_record_count} approved records).`,
      );
      await refreshAll();
    } catch (err) {
      setBannerError(
        err instanceof ApiHttpError
          ? `HTTP ${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Publish failed.',
      );
    } finally {
      setPublishing(false);
    }
  };

  const visibleVenues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return venues.filter((v) => {
      if (statusFilter !== 'all' && v.verification_status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return `${v.id} ${v.name} ${v.region} ${v.category} ${v.source_url}`
        .toLowerCase()
        .includes(q);
    });
  }, [venues, search, statusFilter]);

  const pendingCandidates = useMemo(
    () =>
      venues.filter(
        (v) =>
          v.verification_status === 'pending' ||
          v.verification_status === 'duplicate',
      ),
    [venues],
  );

  // Unauthenticated gate
  if (!user) {
    return (
      <section
        aria-label="Internal authentication"
        className="mx-auto max-w-2xl border border-white/15 bg-black p-6 sm:p-10"
      >
        <p className="eyebrow text-neutral-500">
          Server-enforced access control · HTTP 401/403
        </p>
        <h2 className="mt-3 text-2xl font-medium tracking-[-0.03em] text-white sm:text-3xl">
          Authenticate to access internal data operations.
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-neutral-400">
          Every endpoint under{' '}
          <code className="text-neutral-200">/internal/*</code> requires a
          signed bearer token verified by FastAPI against the role-permission
          matrix. Sign in with your assigned account; dataset access is granted
          by an administrator.
        </p>

        {bannerError && (
          <div
            role="alert"
            className="mt-6 border border-white/30 bg-white/5 p-4 font-mono text-xs text-white"
          >
            {bannerError}
          </div>
        )}
        {bannerNotice && (
          <div
            role="status"
            className="mt-6 border border-white/15 p-4 font-mono text-xs text-neutral-300"
          >
            {bannerNotice}
          </div>
        )}

        <div className="mt-8 space-y-3">
          {SUPABASE_AUTH ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void signInAs('reviewer');
              }}
              className="space-y-3"
            >
              <input
                aria-label="Email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full border border-white/20 bg-black p-3 text-white"
              />
              <input
                aria-label="Password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full border border-white/20 bg-black p-3 text-white"
              />
              <button
                disabled={authLoading}
                className="border border-white/20 p-3 text-white"
              >
                Sign in
              </button>
            </form>
          ) : (
            ROLES.map((role) => (
              <button
                key={role.id}
                type="button"
                disabled={authLoading}
                onClick={() => void signInAs(role.id)}
                className="flex w-full items-center justify-between gap-4 border border-white/20 p-4 text-left transition-colors hover:border-white hover:bg-white/5 disabled:opacity-50"
              >
                <div>
                  <p className="text-sm font-medium text-white">{role.label}</p>
                  <p className="mt-1 text-xs text-neutral-400">
                    {role.summary}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs uppercase tracking-[0.12em] text-neutral-300">
                  Sign in →
                </span>
              </button>
            ))
          )}
        </div>

        <p className="mt-6 font-mono text-[11px] text-neutral-500">
          API target: {API_BASE_URL} · Dev session endpoint is disabled when{' '}
          <code>ISLEGRID_ENVIRONMENT=production</code>.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Authenticated identity & role switcher bar */}
      <div className="flex flex-col gap-4 border border-white/15 bg-black p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="border border-white bg-white px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-black">
              {user.role.replace('_', ' ')}
            </span>
            <span className="text-sm font-medium text-white">{user.name}</span>
            <span className="font-mono text-xs text-neutral-500">
              {user.email}
            </span>
          </div>
          <p className="font-mono text-[10px] text-neutral-500">
            Server permissions: {user.permissions.join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
            {SUPABASE_AUTH ? 'Supabase identity' : 'Switch dev role:'}
          </span>
          {!SUPABASE_AUTH &&
            ROLES.map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={authLoading}
                aria-pressed={user.role === r.id}
                onClick={() => void signInAs(r.id)}
                className={`border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${
                  user.role === r.id
                    ? 'border-white bg-white text-black'
                    : 'border-white/20 text-neutral-400 hover:border-white hover:text-white'
                }`}
              >
                {r.label}
              </button>
            ))}
          <button
            type="button"
            onClick={signOut}
            className="border border-white/20 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400 hover:border-white hover:text-white"
          >
            Sign out
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {bannerError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 border border-white/35 bg-white/10 px-4 py-3 font-mono text-xs text-white"
        >
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="text-neutral-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}
      {bannerNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 border border-white/15 bg-black px-4 py-2.5 font-mono text-xs text-neutral-300"
        >
          <span>{bannerNotice}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            className="text-neutral-500 hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      {/* Navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-4">
        <div
          role="tablist"
          aria-label="Internal management screens"
          className="flex flex-wrap border border-white/20"
        >
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`border-r border-white/20 px-3.5 py-2 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors last:border-r-0 ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-black text-neutral-400 hover:text-white'
                }`}
              >
                {t.label}
                {t.id === 'review' && pendingCandidates.length > 0 && (
                  <span className="ml-2 opacity-75">
                    ({pendingCandidates.length})
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={dataLoading}
          className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-400 hover:text-white disabled:opacity-50"
        >
          {dataLoading ? 'Syncing…' : 'Refresh'}
        </button>
      </div>

      {/* SCREEN 1: VENUES & MAP PIN EDITOR */}
      {tab === 'venues' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Venue directory */}
          <div className="space-y-4 lg:col-span-5">
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search venues, regions, URLs…"
                className="min-w-0 flex-1 border border-white/22 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-600 focus:border-white focus:outline-none"
              />
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as VerificationStatus | 'all')
                }
                aria-label="Filter by verification status"
                className="select-minimal py-2 text-xs"
              >
                <option value="all">All statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Pending</option>
                <option value="duplicate">Duplicate</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>

            <div className="flex items-center justify-between">
              <p className="eyebrow text-neutral-500">
                Records ({visibleVenues.length})
              </p>
              <button
                type="button"
                onClick={resetEditorToNew}
                disabled={!hasPermission('venues:write')}
                className="border border-white/25 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-white hover:bg-white hover:text-black disabled:cursor-not-allowed disabled:opacity-40"
              >
                + New venue
              </button>
            </div>

            <ul className="max-h-[620px] divide-y divide-white/10 overflow-y-auto border border-white/15">
              {visibleVenues.map((v) => {
                const selected = v.id === editingId;
                return (
                  <li
                    key={v.id}
                    className={`p-4 transition-colors ${
                      selected ? 'bg-white/10' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => loadVenueIntoEditor(v)}
                      className="w-full text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-medium text-white">
                          {v.name}
                        </span>
                        <StatusBadge status={v.verification_status} />
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-neutral-400">
                        {v.id} · {v.region} · {v.category} · {v.data_kind}
                      </p>
                    </button>
                    <div className="mt-2.5 space-y-1 border-t border-white/8 pt-2 font-mono text-[10px] text-neutral-500">
                      <p className="truncate">
                        Source:{' '}
                        <a
                          href={v.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-neutral-300 underline underline-offset-2 hover:text-white"
                        >
                          {v.source_url}
                        </a>
                      </p>
                      <p>Last updated: {formatDate(v.last_updated)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Map + Add/Edit form */}
          <div className="space-y-6 lg:col-span-7">
            <PinEditorMap
              venues={venues}
              activeCoordinates={formCoords}
              selectedVenueId={editingId}
              canEditPin={hasPermission('venues:write')}
              onCoordinatesChange={setFormCoords}
              onSelectVenue={loadVenueIntoEditor}
            />

            <form
              onSubmit={handleSaveVenue}
              className="space-y-4 border border-white/15 bg-black p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-3">
                <div>
                  <p className="eyebrow text-neutral-500">
                    {editingId ? `Editing ${editingId}` : 'Add venue candidate'}
                  </p>
                  {!hasPermission('venues:write') && (
                    <p className="mt-1 font-mono text-[11px] text-neutral-400">
                      Read-only for {user.role} (server enforces{' '}
                      <code>venues:write</code>).
                    </p>
                  )}
                </div>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetEditorToNew}
                    className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400 hover:text-white"
                  >
                    Switch to new
                  </button>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Venue name
                  </span>
                  <input
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    disabled={!hasPermission('venues:write')}
                    className="w-full border border-white/22 bg-black px-3 py-2 text-sm text-white disabled:opacity-50"
                  />
                </label>

                <label className="block">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Country
                  </span>
                  <select
                    value={formCountry}
                    onChange={(e) => setFormCountry(e.target.value)}
                    disabled={
                      Boolean(editingId) || !hasPermission('venues:write')
                    }
                    className="select-minimal w-full py-2 text-xs disabled:opacity-50"
                  >
                    {EXPLORER_COUNTRY_IDS.map((id) => (
                      <option key={id} value={id}>
                        {getTerritory(id)?.name ?? id}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Region / Parish
                  </span>
                  <input
                    required
                    value={formRegion}
                    onChange={(e) => setFormRegion(e.target.value)}
                    disabled={!hasPermission('venues:write')}
                    className="w-full border border-white/22 bg-black px-3 py-2 text-sm text-white disabled:opacity-50"
                  />
                </label>

                <label className="block">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Category
                  </span>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    disabled={!hasPermission('venues:write')}
                    className="select-minimal w-full py-2 text-xs disabled:opacity-50"
                  >
                    <option value="Entertainment">Entertainment</option>
                    <option value="Mobility">Mobility</option>
                    <option value="Environmental">Environmental</option>
                    <option value="Civic">Civic</option>
                  </select>
                </label>

                <label className="block">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Provenance class
                  </span>
                  <select
                    value={formDataKind}
                    onChange={(e) =>
                      setFormDataKind(e.target.value as DataKind)
                    }
                    disabled={
                      Boolean(editingId) || !hasPermission('venues:write')
                    }
                    className="select-minimal w-full py-2 text-xs disabled:opacity-50"
                  >
                    <option value="synthetic">synthetic</option>
                    <option value="observed">observed</option>
                    <option value="estimated">estimated</option>
                  </select>
                </label>

                <label className="block">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Longitude (EPSG:4326)
                  </span>
                  <input
                    type="number"
                    step="0.000001"
                    required
                    value={formCoords[0]}
                    onChange={(e) =>
                      setFormCoords([Number(e.target.value), formCoords[1]])
                    }
                    disabled={!hasPermission('venues:write')}
                    className="w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-white disabled:opacity-50"
                  />
                </label>

                <label className="block">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Latitude (EPSG:4326)
                  </span>
                  <input
                    type="number"
                    step="0.000001"
                    required
                    value={formCoords[1]}
                    onChange={(e) =>
                      setFormCoords([formCoords[0], Number(e.target.value)])
                    }
                    disabled={!hasPermission('venues:write')}
                    className="w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-white disabled:opacity-50"
                  />
                </label>

                <label className="block sm:col-span-2">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Source URL (required)
                  </span>
                  <input
                    type="url"
                    required
                    value={formSourceUrl}
                    onChange={(e) => setFormSourceUrl(e.target.value)}
                    disabled={!hasPermission('venues:write')}
                    className="w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-white disabled:opacity-50"
                  />
                </label>

                <label className="block sm:col-span-2">
                  <span className="eyebrow mb-1.5 block text-neutral-500">
                    Source evidence notes
                  </span>
                  <textarea
                    rows={2}
                    value={formEvidence}
                    onChange={(e) => setFormEvidence(e.target.value)}
                    disabled={!hasPermission('venues:write')}
                    className="w-full border border-white/22 bg-black px-3 py-2 text-xs text-white disabled:opacity-50"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <p className="font-mono text-[10px] text-neutral-500">
                  Moving coordinates on an approved record resets status to
                  pending review.
                </p>
                <button
                  type="submit"
                  disabled={savingVenue || !hasPermission('venues:write')}
                  className="btn btn-light disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {savingVenue
                    ? 'Saving…'
                    : editingId
                      ? 'Save changes & pin'
                      : 'Create candidate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SCREEN 2: UPLOAD CSV / GEOJSON */}
      {tab === 'upload' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleUpload}
            className="space-y-4 border border-white/15 bg-black p-6 lg:col-span-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-3">
              <p className="eyebrow text-neutral-400">
                Upload CSV or GeoJSON candidates
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUploadFormat('csv');
                    setUploadContent(SAMPLE_CSV);
                  }}
                  className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400 hover:text-white"
                >
                  Load CSV sample
                </button>
                <span className="text-neutral-700">|</span>
                <button
                  type="button"
                  onClick={() => {
                    setUploadFormat('geojson');
                    setUploadContent(SAMPLE_GEOJSON);
                  }}
                  className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400 hover:text-white"
                >
                  Load GeoJSON sample
                </button>
              </div>
            </div>

            {!hasPermission('uploads:create') && (
              <p className="border border-white/20 bg-white/5 p-3 font-mono text-xs text-neutral-300">
                Role <strong>{user.role}</strong> cannot upload batches (server
                enforces <code>uploads:create</code>).
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="eyebrow mb-1.5 block text-neutral-500">
                  Format
                </span>
                <select
                  value={uploadFormat}
                  onChange={(e) =>
                    setUploadFormat(e.target.value as 'csv' | 'geojson')
                  }
                  className="select-minimal w-full py-2 text-xs"
                >
                  <option value="csv">CSV</option>
                  <option value="geojson">GeoJSON (FeatureCollection)</option>
                </select>
              </label>
              <label className="block">
                <span className="eyebrow mb-1.5 block text-neutral-500">
                  Country
                </span>
                <select
                  value={uploadCountry}
                  onChange={(e) => setUploadCountry(e.target.value)}
                  className="select-minimal w-full py-2 text-xs"
                >
                  {EXPLORER_COUNTRY_IDS.map((id) => (
                    <option key={id} value={id}>
                      {getTerritory(id)?.name ?? id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="eyebrow mb-1.5 block text-neutral-500">
                  Provenance class
                </span>
                <select
                  value={uploadDataKind}
                  onChange={(e) =>
                    setUploadDataKind(e.target.value as DataKind)
                  }
                  className="select-minimal w-full py-2 text-xs"
                >
                  <option value="synthetic">synthetic</option>
                  <option value="observed">observed</option>
                  <option value="estimated">estimated</option>
                </select>
              </label>
            </div>

            <label className="block">
              <span className="eyebrow mb-1.5 block text-neutral-500">
                Default source URL
              </span>
              <input
                type="url"
                required
                value={uploadSourceUrl}
                onChange={(e) => setUploadSourceUrl(e.target.value)}
                className="w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-white"
              />
            </label>

            <label className="block">
              <span className="eyebrow mb-1.5 block text-neutral-500">
                Choose .csv or .geojson file
              </span>
              <input
                type="file"
                accept=".csv,.geojson,.json"
                onChange={(e) => void handleFileInput(e)}
                className="block w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-neutral-300 file:mr-4 file:border-0 file:bg-white file:px-3 file:py-1 file:font-mono file:text-[10px] file:uppercase file:text-black"
              />
            </label>

            <label className="block">
              <span className="eyebrow mb-1.5 block text-neutral-500">
                Payload preview
              </span>
              <textarea
                rows={8}
                required
                value={uploadContent}
                onChange={(e) => setUploadContent(e.target.value)}
                className="w-full border border-white/22 bg-black p-3 font-mono text-xs leading-relaxed text-neutral-200"
              />
            </label>

            <button
              type="submit"
              disabled={uploading || !hasPermission('uploads:create')}
              className="btn btn-light disabled:cursor-not-allowed disabled:opacity-40"
            >
              {uploading ? 'Validating & importing…' : 'Upload candidate batch'}
            </button>
          </form>

          <div className="space-y-4 border border-white/15 bg-black p-6 lg:col-span-4">
            <p className="eyebrow text-neutral-400">Import result</p>
            {!uploadResult ? (
              <p className="text-xs leading-relaxed text-neutral-500">
                Uploaded rows are validated against WGS84 bounds, assigned
                pending verification status, and automatically checked for
                proximity or name duplicates.
              </p>
            ) : (
              <div className="space-y-4 font-mono text-xs">
                <dl className="grid grid-cols-2 gap-3 border-y border-white/12 py-4">
                  <div>
                    <dt className="text-[10px] uppercase text-neutral-500">
                      Imported
                    </dt>
                    <dd className="mt-1 text-lg text-white">
                      {uploadResult.imported_count}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-neutral-500">
                      Duplicates flagged
                    </dt>
                    <dd className="mt-1 text-lg text-sky-300">
                      {uploadResult.flagged_duplicates}
                    </dd>
                  </div>
                </dl>
                {uploadResult.rejected_rows.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase text-neutral-400">
                      Rejected rows
                    </p>
                    <ul className="mt-2 space-y-1 text-[11px] text-neutral-400">
                      {uploadResult.rejected_rows.map((msg) => (
                        <li key={msg}>• {msg}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SCREEN 3: DUPLICATE REVIEW & CANDIDATE APPROVALS */}
      {tab === 'review' && (
        <div className="space-y-8">
          {!hasPermission('candidates:review') && (
            <p className="border border-white/20 bg-white/5 p-3 font-mono text-xs text-neutral-300">
              Role <strong>{user.role}</strong> cannot approve or reject
              candidates (server enforces <code>candidates:review</code>).
            </p>
          )}

          {/* Duplicate pairs */}
          <section className="space-y-4">
            <p className="eyebrow text-neutral-400">
              Detected duplicate pairs ({duplicates.length})
            </p>
            {duplicates.length === 0 ? (
              <div className="border border-white/12 p-6 text-xs text-neutral-500">
                No proximity or name duplicate pairs currently detected.
              </div>
            ) : (
              <div className="space-y-4">
                {duplicates.map((pair) => (
                  <div
                    key={pair.pair_id}
                    className="border border-white/20 bg-black p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-3 font-mono text-[11px]">
                      <span className="text-sky-300">
                        Distance: {pair.distance_meters} m · Name similarity:{' '}
                        {Math.round(pair.name_similarity * 100)}%
                      </span>
                      <span className="text-neutral-500">{pair.pair_id}</span>
                    </div>
                    <div className="mt-4 grid gap-4 md:grid-cols-2">
                      <EvidenceBlock
                        label="Candidate"
                        record={pair.candidate}
                      />
                      <EvidenceBlock
                        label="Existing record"
                        record={pair.existing}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Pending candidate queue */}
          <section className="space-y-4">
            <p className="eyebrow text-neutral-400">
              Candidate approval queue ({pendingCandidates.length})
            </p>
            {pendingCandidates.length === 0 ? (
              <div className="border border-white/12 p-6 text-xs text-neutral-500">
                All candidates have been reviewed.
              </div>
            ) : (
              <ul className="divide-y divide-white/12 border border-white/15">
                {pendingCandidates.map((item) => (
                  <li key={item.id} className="space-y-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h4 className="text-sm font-medium text-white">
                            {item.name}
                          </h4>
                          <StatusBadge status={item.verification_status} />
                          <span className="font-mono text-[10px] uppercase text-neutral-400">
                            {item.data_kind}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-neutral-400">
                          {item.id} · {item.region} · Lon/Lat{' '}
                          {item.coordinates[0]}, {item.coordinates[1]}
                        </p>
                      </div>
                      <p className="font-mono text-[10px] text-neutral-500">
                        Last updated: {formatDate(item.last_updated)}
                      </p>
                    </div>

                    <p className="text-xs text-neutral-300">
                      {item.evidence_notes || 'No evidence notes provided.'}
                    </p>
                    <p className="font-mono text-[11px] text-neutral-400">
                      Source URL:{' '}
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-neutral-200 underline underline-offset-2"
                      >
                        {item.source_url}
                      </a>
                    </p>

                    <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={reviewNotes[item.id] ?? ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Reviewer verification note…"
                        disabled={!hasPermission('candidates:review')}
                        className="min-w-0 flex-1 border border-white/20 bg-black px-3 py-1.5 text-xs text-white placeholder:text-neutral-600 disabled:opacity-40"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!hasPermission('candidates:review')}
                          onClick={() => void handleReview(item.id, 'approve')}
                          className="border border-white bg-white px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-black hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={!hasPermission('candidates:review')}
                          onClick={() =>
                            void handleReview(item.id, 'mark_duplicate')
                          }
                          className="border border-white/25 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-200 hover:border-white disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Mark duplicate
                        </button>
                        <button
                          type="button"
                          disabled={!hasPermission('candidates:review')}
                          onClick={() => void handleReview(item.id, 'reject')}
                          className="border border-white/25 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400 hover:border-white hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* SCREEN 4: COUNTRY DATASETS */}
      {tab === 'datasets' && (
        <div className="space-y-4">
          {!hasPermission('datasets:manage') && (
            <p className="border border-white/20 bg-white/5 p-3 font-mono text-xs text-neutral-300">
              Read-only view for <strong>{user.role}</strong> (server enforces{' '}
              <code>datasets:manage</code> for Administrator edits).
            </p>
          )}
          <div className="overflow-x-auto border border-white/15">
            <table className="w-full min-w-[780px] border-collapse text-left">
              <thead>
                <tr className="border-b border-white/20 font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
                  <th className="px-4 py-3">Country / Dataset</th>
                  <th className="px-4 py-3">Market</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Provenance</th>
                  <th className="px-4 py-3">Source URL</th>
                  <th className="px-4 py-3">Last updated</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 text-xs">
                {datasets.map((ds) => (
                  <tr key={ds.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-white">
                        {ds.country_name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-neutral-400">
                        {ds.title}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-neutral-500">
                        {ds.id} · Version:{' '}
                        {ds.published_version ?? 'Unpublished'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] uppercase">
                      <span
                        className={
                          ds.market_status === 'active'
                            ? 'text-white'
                            : 'text-neutral-500'
                        }
                      >
                        {ds.market_status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={ds.verification_status} />
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] uppercase text-neutral-300">
                      {ds.data_kind}
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3.5 font-mono text-[11px]">
                      <a
                        href={ds.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-neutral-300 underline underline-offset-2 hover:text-white"
                      >
                        {ds.source_url}
                      </a>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-neutral-400">
                      {formatDate(ds.last_updated)}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={!hasPermission('datasets:manage')}
                        className="mr-2 border border-white/25 px-2 py-1 text-xs"
                        onClick={async () => {
                          try {
                            await client.updateDataset(ds.id, {
                              verification_status: 'approved',
                            });
                            await refreshAll();
                            setBannerNotice('Dataset metadata approved.');
                          } catch (error) {
                            setBannerError(
                              error instanceof Error
                                ? error.message
                                : 'Approval failed',
                            );
                          }
                        }}
                      >
                        Approve metadata
                      </button>
                      <button
                        type="button"
                        disabled={!hasPermission('datasets:manage')}
                        onClick={() => void handleToggleDatasetMarket(ds)}
                        className="border border-white/25 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-200 hover:border-white hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Set{' '}
                        {ds.market_status === 'active'
                          ? 'coming soon'
                          : 'active'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <label className="block border border-white/15 p-4 text-sm text-neutral-300">
        Dataset for new candidates and uploads
        <select
          aria-label="Candidate dataset"
          value={datasetId}
          onChange={(event) => setDatasetId(event.target.value)}
          className="ml-3 border border-white/20 bg-black p-2"
        >
          <option value="">Unassigned (administrators only)</option>
          {datasets.map((dataset) => (
            <option key={dataset.id} value={dataset.id}>
              {dataset.title}
            </option>
          ))}
        </select>
      </label>
      {tab === 'quality' && hasPermission('versions:publish') && (
        <form
          className="space-y-3 border border-white/15 bg-black p-6"
          onSubmit={async (event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            try {
              const result = await client.promoteRelease({
                country_code: publishCountry,
                version: publishVersion,
                dataset_id: String(values.get('dataset_id')),
                country_id: String(values.get('country_id')),
                source_id: String(values.get('source_id')),
                observed_at: new Date(
                  String(values.get('observed_at')),
                ).toISOString(),
                confidence: Number(values.get('confidence')),
                method: String(values.get('method')),
              });
              setBannerNotice(
                `Promoted ${result.promoted_count} approved records to the internal canonical dataset.`,
              );
              setBannerError(null);
            } catch (error) {
              setBannerError(
                error instanceof Error ? error.message : 'Promotion failed',
              );
            }
          }}
        >
          <h3 className="text-white">
            Promote approved release to canonical dataset
          </h3>
          <p className="text-xs text-neutral-400">
            Uses the country and version selected below. Target source and
            country must already exist. Data remains private.
          </p>
          {[
            'dataset_id',
            'country_id',
            'source_id',
            'observed_at',
            'confidence',
            'method',
          ].map((field) => (
            <label key={field} className="block text-xs text-neutral-300">
              {field.replaceAll('_', ' ')}
              <input
                name={field}
                required
                type={
                  field === 'confidence'
                    ? 'number'
                    : field === 'observed_at'
                      ? 'datetime-local'
                      : 'text'
                }
                min={field === 'confidence' ? 0 : undefined}
                max={field === 'confidence' ? 1 : undefined}
                step={field === 'confidence' ? 0.01 : undefined}
                className="ml-2 border border-white/20 bg-black p-2 text-white"
              />
            </label>
          ))}
          <button className="border border-white/20 px-4 py-2 text-white">
            Promote reviewed snapshot
          </button>
        </form>
      )}

      {tab === 'venues' && editingId && hasPermission('venues:write') && (
        <button
          className="border border-white/20 px-4 py-2 text-sm"
          onClick={async () => {
            try {
              await client.archiveVenue(editingId);
              setEditingId(null);
              await refreshAll();
              setBannerNotice('Venue archived; audit history retained.');
            } catch (error) {
              setBannerError(
                error instanceof Error ? error.message : 'Archive failed',
              );
            }
          }}
        >
          Archive selected venue
        </button>
      )}
      {/* SCREEN 5: QUALITY REPORTS & PUBLISHING */}
      {tab === 'quality' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <section className="border border-white/15 bg-black p-6">
              <div className="flex items-baseline justify-between gap-4 border-b border-white/12 pb-3">
                <p className="eyebrow text-neutral-400">Data quality report</p>
                {quality && (
                  <span className="font-mono text-[10px] text-neutral-500">
                    Generated {formatDate(quality.generated_at)}
                  </span>
                )}
              </div>

              {quality && (
                <>
                  <dl className="mt-5 grid grid-cols-2 gap-px border border-white/12 bg-white/12 sm:grid-cols-4">
                    <div className="bg-black p-3.5">
                      <dt className="eyebrow text-neutral-500">Approved</dt>
                      <dd className="mt-1.5 font-mono text-xl text-white">
                        {quality.counts_by_status.approved}
                      </dd>
                    </div>
                    <div className="bg-black p-3.5">
                      <dt className="eyebrow text-neutral-500">Pending</dt>
                      <dd className="mt-1.5 font-mono text-xl text-sky-300">
                        {quality.counts_by_status.pending}
                      </dd>
                    </div>
                    <div className="bg-black p-3.5">
                      <dt className="eyebrow text-neutral-500">Duplicates</dt>
                      <dd className="mt-1.5 font-mono text-xl text-neutral-300">
                        {quality.duplicate_pair_count}
                      </dd>
                    </div>
                    <div className="bg-black p-3.5">
                      <dt className="eyebrow text-neutral-500">Rejected</dt>
                      <dd className="mt-1.5 font-mono text-xl text-neutral-500">
                        {quality.counts_by_status.rejected}
                      </dd>
                    </div>
                  </dl>

                  <ul className="mt-6 divide-y divide-white/10 border-t border-white/12">
                    {quality.checks.map((chk) => (
                      <li
                        key={chk.id}
                        className="flex items-start justify-between gap-4 py-3.5"
                      >
                        <div>
                          <p className="text-sm font-medium text-white">
                            {chk.label}
                          </p>
                          <p className="mt-0.5 text-xs text-neutral-400">
                            {chk.detail}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
                            chk.passed
                              ? 'border-white bg-white text-black'
                              : 'border-white/30 text-neutral-300'
                          }`}
                        >
                          {chk.passed ? 'Pass' : 'Attention'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            {/* Published releases history */}
            <section className="border border-white/15 bg-black p-6">
              <p className="eyebrow border-b border-white/12 pb-3 text-neutral-400">
                Published version history ({releases.length})
              </p>
              <ul className="mt-3 divide-y divide-white/10">
                {releases.map((rel) => (
                  <li
                    key={`${rel.version}-${rel.published_at}`}
                    className="py-3.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-mono text-sm font-medium text-white">
                        v{rel.version} · {rel.country_id}
                      </span>
                      <span className="font-mono text-[11px] text-neutral-400">
                        {rel.approved_record_count} approved · {rel.data_kind}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-neutral-400">{rel.notes}</p>
                    <p className="mt-1 font-mono text-[10px] text-neutral-500">
                      Published {formatDate(rel.published_at)} by{' '}
                      {rel.published_by}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Publish approved version panel */}
          <form
            onSubmit={handlePublish}
            className="space-y-4 self-start border border-white/15 bg-black p-6 lg:col-span-5"
          >
            <p className="eyebrow border-b border-white/12 pb-3 text-neutral-400">
              Publish approved version
            </p>
            {!hasPermission('versions:publish') && (
              <p className="border border-white/20 bg-white/5 p-3 font-mono text-xs text-neutral-300">
                Role <strong>{user.role}</strong> cannot publish releases
                (server enforces <code>versions:publish</code> for
                Administrator).
              </p>
            )}
            <label className="block">
              <span className="eyebrow mb-1.5 block text-neutral-500">
                Country
              </span>
              <select
                value={publishCountry}
                onChange={(e) => setPublishCountry(e.target.value)}
                disabled={!hasPermission('versions:publish')}
                className="select-minimal w-full py-2 text-xs disabled:opacity-40"
              >
                {EXPLORER_COUNTRY_IDS.map((id) => (
                  <option key={id} value={id}>
                    {getTerritory(id)?.name ?? id}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="eyebrow mb-1.5 block text-neutral-500">
                Release version tag
              </span>
              <input
                required
                value={publishVersion}
                onChange={(e) => setPublishVersion(e.target.value)}
                disabled={!hasPermission('versions:publish')}
                className="w-full border border-white/22 bg-black px-3 py-2 font-mono text-xs text-white disabled:opacity-40"
              />
            </label>
            <label className="block">
              <span className="eyebrow mb-1.5 block text-neutral-500">
                Release notes
              </span>
              <textarea
                rows={3}
                required
                value={publishNotes}
                onChange={(e) => setPublishNotes(e.target.value)}
                disabled={!hasPermission('versions:publish')}
                className="w-full border border-white/22 bg-black px-3 py-2 text-xs text-white disabled:opacity-40"
              />
            </label>
            <button
              type="submit"
              disabled={publishing || !hasPermission('versions:publish')}
              className="btn btn-light w-full justify-center disabled:cursor-not-allowed disabled:opacity-40"
            >
              {publishing ? 'Publishing…' : 'Publish approved snapshot'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: VerificationStatus }) {
  const styles: Record<VerificationStatus, string> = {
    approved: 'border-white bg-white text-black',
    pending: 'border-sky-400/60 text-sky-300',
    duplicate: 'border-white/35 text-neutral-200',
    rejected: 'border-white/15 text-neutral-500',
  };
  return (
    <span
      className={`shrink-0 border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] ${styles[status]}`}
    >
      {status}
    </span>
  );
}

function EvidenceBlock({
  label,
  record,
}: {
  label: string;
  record: VenueRecord;
}) {
  return (
    <div className="border border-white/12 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow text-neutral-500">{label}</p>
        <StatusBadge status={record.verification_status} />
      </div>
      <p className="mt-2 text-sm font-medium text-white">{record.name}</p>
      <p className="mt-1 font-mono text-[11px] text-neutral-400">
        {record.id} · {record.coordinates[0]}, {record.coordinates[1]}
      </p>
      <p className="mt-2 text-xs text-neutral-300">
        {record.evidence_notes || 'No notes'}
      </p>
      <p className="mt-2 truncate font-mono text-[10px] text-neutral-400">
        Source:{' '}
        <a
          href={record.source_url}
          target="_blank"
          rel="noreferrer"
          className="text-neutral-200 underline underline-offset-2"
        >
          {record.source_url}
        </a>
      </p>
      <p className="mt-1 font-mono text-[10px] text-neutral-500">
        Last updated: {formatDate(record.last_updated)}
      </p>
    </div>
  );
}
