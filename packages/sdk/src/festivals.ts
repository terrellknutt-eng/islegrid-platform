import type { DataKind } from './index';
import { ApiHttpError } from './internal';

export interface FestivalSummary {
  id: string;
  name: string;
  country_iso3: string;
  year: number;
  data_kind: DataKind;
  generated_at: string;
  run_id: string;
  corridor_kind: string;
  counts: {
    events?: number;
    mapped_events?: number;
    closures?: number;
    verified_routes?: number;
    infrastructure?: Record<string, number>;
  };
  status: Record<string, string>;
}

export interface FestivalBufferRow {
  buffer_m: number;
  area_km2: number;
  commercial_total: number;
  parking_total: number;
  accommodation_total: number;
  transport_total: number;
  population_estimate: number;
}

export interface FestivalAccessibilityRow {
  venue_name: string;
  location_source: string;
  nearest_parking_euclidean_m: number | null;
  nearest_parking_network_m: number | null;
  parking_within_2000m_euclidean: number;
  nearest_transport_euclidean_m: number | null;
  nearest_transport_network_m: number | null;
  transport_within_2000m_euclidean: number;
  nearest_accommodation_euclidean_m: number | null;
  nearest_accommodation_network_m: number | null;
  accommodation_within_2000m_euclidean: number;
  nearest_corridor_euclidean_m: number | null;
  data_kind: DataKind;
}

export interface FestivalSponsorCatchment {
  venue_name: string;
  radius_m: number;
  commercial_establishments: number;
  population_estimate: number;
  bars: number;
  restaurants: number;
  fuel: number;
  supermarkets: number;
  convenience: number;
  alcohol_shops: number;
  data_kind: DataKind;
}

export interface FestivalEventRow {
  event_id: string;
  name: string;
  event_type: string;
  starts_at: string;
  ends_at: string | null;
  local_date: string;
  season: string;
  venue_name: string;
  mapped: boolean;
  longitude: number | null;
  latitude: number | null;
  location_source: string;
  price_min: number | null;
  price_max: number | null;
  currency: string | null;
  source_url: string;
  notes: string;
  data_kind: DataKind;
}

export interface FestivalIntelligenceResponse {
  festival: {
    id: string;
    name: string;
    country_iso3: string;
    timezone: string;
    projected_crs: string;
    study_bbox?: [number, number, number, number];
  };
  run_id: string;
  generated_at: string;
  data_kind: DataKind;
  corridor_kind: string;
  available_years: number[];
  available_seasons: Array<{ id: string; label: string }>;
  selected_year: number | null;
  selected_season: string;
  parameters: Record<string, unknown>;
  units: Record<string, string>;
  status: Record<string, string>;
  counts: {
    events?: number;
    mapped_events?: number;
    closures?: number;
    verified_routes?: number;
    infrastructure?: Record<string, number>;
  };
  caveats: string[];
  provenance_layers: Array<{
    layer: string;
    data_kind: DataKind;
    source: string;
    date: string;
    notes: string;
  }>;
  methodology: Array<{ topic: string; detail: string }>;
  downloads: Array<{
    filename: string;
    content_type: string;
    description: string;
    url: string;
  }>;
  corridor_buffer_summary: FestivalBufferRow[];
  venue_accessibility: FestivalAccessibilityRow[];
  sponsor_catchments: FestivalSponsorCatchment[];
  events: FestivalEventRow[];
  events_per_day: Array<{ local_date: string; events: number }>;
  scheduling_overlap: Array<{
    event_a: string;
    event_b: string;
    local_date: string;
    overlap: string;
  }>;
  ticket_prices: Array<{
    event_id: string;
    name: string;
    venue_name: string;
    price_min: number | null;
    price_max: number | null;
    currency: string;
    price_source_url: string;
  }>;
  venue_utilization: Array<{
    venue_name: string;
    year: number;
    listed_events: number;
  }>;
  layers: {
    closure_corridors: Record<string, unknown>;
    routes: Record<string, unknown>;
    corridor_buffers: Record<string, unknown>;
    venue_catchments: Record<string, unknown>;
    events: Record<string, unknown>;
    infrastructure: Record<string, unknown>;
    event_density_h3: Record<string, unknown>;
  };
}

export function createFestivalClient(
  baseUrl: string,
  fetcher: typeof fetch = fetch,
) {
  const root = baseUrl.replace(/\/+$/, '');

  async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
    const res = await fetcher(`${root}${path}`, {
      signal: signal ?? AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      let detail = `API request failed (${res.status})`;
      try {
        const body = (await res.json()) as { detail?: unknown };
        if (typeof body.detail === 'string') detail = body.detail;
      } catch {
        // Ignore non-JSON body.
      }
      throw new ApiHttpError(res.status, detail);
    }
    return (await res.json()) as T;
  }

  return {
    listFestivals(signal?: AbortSignal): Promise<FestivalSummary[]> {
      return getJson<FestivalSummary[]>('/intelligence/festivals', signal);
    },

    getFestival(
      festivalId: string,
      params?: {
        year?: number | null;
        season?: string | null;
        signal?: AbortSignal;
      },
    ): Promise<FestivalIntelligenceResponse> {
      const query = new URLSearchParams();
      if (params?.year) query.set('year', String(params.year));
      if (params?.season && params.season !== 'all') {
        query.set('season', params.season);
      }
      const suffix = query.toString() ? `?${query.toString()}` : '';
      return getJson<FestivalIntelligenceResponse>(
        `/intelligence/festivals/${encodeURIComponent(festivalId)}${suffix}`,
        params?.signal,
      );
    },

    downloadUrl(artifactUrl: string): string {
      return `${root}${artifactUrl}`;
    },
  };
}
