import type { DataKind } from './index';
import { ApiHttpError } from './internal';

export type IntelligenceViewId =
  | 'density'
  | 'events'
  | 'seasonality'
  | 'genre'
  | 'price'
  | 'accessibility'
  | 'saturation';

export interface IntelligenceDownloadArtifact {
  filename: string;
  content_type: string;
  description: string;
  url: string;
}

export interface IntelligenceMetricDefinition {
  id: string;
  view: string;
  name: string;
  definition: string;
  units: string;
  crs: string;
}

export interface IntelligenceSourceInfo {
  layer: string;
  source: string;
  data_kind: DataKind;
  license: string;
}

export interface IntelligenceSummary {
  venues: number;
  event_listings: number;
  h3_cells: number;
  dbscan_clusters: number;
  population_weighted_mean_distance_km: number;
  share_within_10km_pct: number;
  median_price_jmd: number | null;
  peak_day_h3_listings: number;
}

export interface IntelligenceParishRow {
  name: string;
  iso_3166_2: string;
  area_km2: number;
  venues: number;
  event_listings: number;
  population_estimate: number;
  venues_per_100km2: number;
  venues_per_10k_people: number;
  mean_distance_km: number | null;
  share_within_10km: number | null;
  median_price_min: number | null;
  price_currency: string | null;
  data_kind: DataKind;
}

export interface IntelligenceVenueRow {
  venue_id: string;
  name: string;
  category: string;
  parish: string;
  community: string;
  event_listings: number;
  listing_days: number;
  listing_day_share: number;
  genre_cluster: number;
  top_genres: string;
  nearest_road_m: number;
  nearest_road_class: string;
  population_within_10km: number;
  mean_competing_listings: number;
  data_kind: DataKind;
}

export interface EntertainmentIntelligenceResponse {
  country_id: 'JAM';
  country_name: string;
  run_id: string;
  data_kind: DataKind;
  synthetic_note: string | null;
  engine_version: string;
  generated_at: string;
  selected_parish: string | null;
  date_filter: {
    from: string | null;
    to: string | null;
    min_date: string;
    max_date: string;
  };
  available_parishes: string[];
  parameters: Record<string, unknown>;
  units: Record<string, string>;
  caveats: string[];
  metric_definitions: IntelligenceMetricDefinition[];
  sources: IntelligenceSourceInfo[];
  download_permitted: boolean;
  downloads: IntelligenceDownloadArtifact[];
  summary: IntelligenceSummary;
  layers: {
    parishes: Record<string, unknown>;
    h3_cells: Record<string, unknown>;
    dbscan_clusters: Record<string, unknown>;
    venues: Record<string, unknown>;
  };
  charts: {
    seasonality: {
      by_month: Array<{ month: number; event_listings: number }>;
      by_season: Array<{ season: string; event_listings: number }>;
      by_weekday: Array<{ weekday: string; event_listings: number }>;
      by_hour: Array<{ hour: number; event_listings: number }>;
    };
    genres: {
      clusters: Array<{
        genre_cluster: number;
        venues: number;
        top_genres: string;
      }>;
      top_genres: Array<{ genre: string; listings: number }>;
    };
    ticket_prices: Array<{
      parish: string;
      currency: string;
      priced_listings: number;
      median_price_min: number;
      min_price_min: number;
      max_price_max: number;
    }>;
    accessibility: Array<{
      parish: string;
      population_estimate: number;
      mean_distance_km: number;
      share_within_5km: number;
      share_within_10km: number;
      share_within_20km: number;
    }>;
    saturation: {
      top_days_h3: Array<{
        local_date: string;
        h3_cell: string;
        parish: string;
        event_listings: number;
      }>;
      competition_distribution: Array<{
        competing_listings: string;
        events: number;
      }>;
    };
  };
  tables: {
    parishes: IntelligenceParishRow[];
    venues: IntelligenceVenueRow[];
  };
}

export function createIntelligenceClient(
  baseUrl: string,
  fetcher: typeof fetch = fetch,
) {
  const root = baseUrl.replace(/\/+$/, '');
  return {
    async getJamaicaEntertainment(params?: {
      parish?: string | null;
      dateFrom?: string | null;
      dateTo?: string | null;
      signal?: AbortSignal;
    }): Promise<EntertainmentIntelligenceResponse> {
      const query = new URLSearchParams();
      if (params?.parish) query.set('parish', params.parish);
      if (params?.dateFrom) query.set('date_from', params.dateFrom);
      if (params?.dateTo) query.set('date_to', params.dateTo);
      const suffix = query.toString() ? `?${query.toString()}` : '';
      const response = await fetcher(
        `${root}/intelligence/entertainment/jamaica${suffix}`,
        {
          signal: params?.signal ?? AbortSignal.timeout(12_000),
        },
      );
      if (!response.ok) {
        let detail = `API request failed (${response.status})`;
        try {
          const body = (await response.json()) as { detail?: unknown };
          if (typeof body.detail === 'string') detail = body.detail;
        } catch {
          // Ignore non-JSON body.
        }
        throw new ApiHttpError(response.status, detail);
      }
      return (await response.json()) as EntertainmentIntelligenceResponse;
    },

    downloadUrl(artifactUrl: string): string {
      return `${root}${artifactUrl}`;
    },
  };
}
