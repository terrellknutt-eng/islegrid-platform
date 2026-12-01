import type { DataKind } from './index';

export type InternalRole = 'administrator' | 'data_editor' | 'reviewer';

export type InternalPermission =
  | 'venues:read'
  | 'venues:write'
  | 'uploads:create'
  | 'candidates:review'
  | 'datasets:read'
  | 'datasets:manage'
  | 'quality:read'
  | 'versions:publish';

export type VerificationStatus =
  'pending' | 'approved' | 'rejected' | 'duplicate';

export interface AuthenticatedUser {
  subject: string;
  email: string;
  name: string;
  role: InternalRole;
  permissions: InternalPermission[];
}

export interface SessionResponse {
  access_token: string;
  token_type: 'bearer';
  user: AuthenticatedUser;
}

export interface VenueRecord {
  dataset_id?: string | null;
  id: string;
  name: string;
  country_id: string;
  region: string;
  category: string;
  coordinates: [number, number];
  verification_status: VerificationStatus;
  source_url: string;
  evidence_notes: string;
  data_kind: DataKind;
  last_updated: string;
  updated_by: string;
  reviewed_by: string | null;
  review_notes: string | null;
}

export interface VenueCreatePayload {
  dataset_id?: string;
  name: string;
  country_id: string;
  region: string;
  category: string;
  coordinates: [number, number];
  source_url: string;
  evidence_notes?: string;
  data_kind?: DataKind;
}

export interface VenueUpdatePayload {
  name?: string;
  region?: string;
  category?: string;
  coordinates?: [number, number];
  source_url?: string;
  evidence_notes?: string;
}

export interface ReviewDecisionPayload {
  action: 'approve' | 'reject' | 'mark_duplicate';
  notes: string;
}

export interface UploadBatchPayload {
  dataset_id?: string;
  format: 'csv' | 'geojson';
  country_id: string;
  default_source_url: string;
  data_kind: DataKind;
  content: string;
}

export interface UploadBatchResult {
  imported_count: number;
  flagged_duplicates: number;
  rejected_rows: string[];
  venues: VenueRecord[];
}

export interface DuplicatePair {
  pair_id: string;
  candidate: VenueRecord;
  existing: VenueRecord;
  distance_meters: number;
  name_similarity: number;
}

export interface CountryDatasetRecord {
  id: string;
  country_id: string;
  country_name: string;
  market_status: 'active' | 'coming_soon';
  title: string;
  data_kind: DataKind;
  verification_status: VerificationStatus;
  source_url: string;
  license: string;
  crs: string;
  published_version: string | null;
  last_updated: string;
}

export interface CountryDatasetUpdatePayload {
  market_status?: 'active' | 'coming_soon';
  verification_status?: VerificationStatus;
  source_url?: string;
  license?: string;
}

export interface QualityCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface QualityReport {
  generated_at: string;
  total_records: number;
  counts_by_status: Record<VerificationStatus, number>;
  counts_by_data_kind: Record<DataKind, number>;
  duplicate_pair_count: number;
  missing_source_url_count: number;
  publish_ready_count: number;
  checks: QualityCheckItem[];
}

export interface PublishedRelease {
  version: string;
  country_id: string;
  published_at: string;
  published_by: string;
  approved_record_count: number;
  data_kind: DataKind;
  notes: string;
}

export interface PublishReleasePayload {
  country_id: string;
  version: string;
  notes: string;
}

export class ApiHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

export function createInternalClient(
  baseUrl: string,
  getToken: () => string | null,
  fetcher: typeof fetch = fetch,
) {
  const root = baseUrl.replace(/\/+$/, '');

  async function request<T>(
    path: string,
    init: RequestInit = {},
    authenticated = true,
  ): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (authenticated) {
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetcher(`${root}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      let detail = `API request failed (${response.status})`;
      try {
        const body = (await response.json()) as { detail?: unknown };
        if (typeof body.detail === 'string') detail = body.detail;
      } catch {
        // Ignore non-JSON error payloads.
      }
      throw new ApiHttpError(response.status, detail);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  return {
    createDevSession(role: InternalRole): Promise<SessionResponse> {
      return request<SessionResponse>(
        '/internal/auth/dev-session',
        { method: 'POST', body: JSON.stringify({ role }) },
        false,
      );
    },

    me(): Promise<AuthenticatedUser> {
      return request<AuthenticatedUser>('/internal/auth/me');
    },

    listVenues(params?: {
      country_id?: string;
      verification_status?: VerificationStatus;
      search?: string;
    }): Promise<VenueRecord[]> {
      const query = new URLSearchParams();
      if (params?.country_id) query.set('country_id', params.country_id);
      if (params?.verification_status) {
        query.set('verification_status', params.verification_status);
      }
      if (params?.search) query.set('search', params.search);
      const suffix = query.toString() ? `?${query.toString()}` : '';
      return request<VenueRecord[]>(`/internal/venues${suffix}`);
    },

    createVenue(payload: VenueCreatePayload): Promise<VenueRecord> {
      return request<VenueRecord>('/internal/venues', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    updateVenue(
      venueId: string,
      payload: VenueUpdatePayload,
    ): Promise<VenueRecord> {
      return request<VenueRecord>(
        `/internal/venues/${encodeURIComponent(venueId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
    },

    uploadBatch(payload: UploadBatchPayload): Promise<UploadBatchResult> {
      return request<UploadBatchResult>('/internal/uploads', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    listDuplicates(): Promise<DuplicatePair[]> {
      return request<DuplicatePair[]>('/internal/duplicates');
    },

    reviewCandidate(
      venueId: string,
      payload: ReviewDecisionPayload,
    ): Promise<VenueRecord> {
      return request<VenueRecord>(
        `/internal/candidates/${encodeURIComponent(venueId)}/review`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
    },

    listDatasets(): Promise<CountryDatasetRecord[]> {
      return request<CountryDatasetRecord[]>('/internal/datasets');
    },

    updateDataset(
      datasetId: string,
      payload: CountryDatasetUpdatePayload,
    ): Promise<CountryDatasetRecord> {
      return request<CountryDatasetRecord>(
        `/internal/datasets/${encodeURIComponent(datasetId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
    },

    getQualityReport(): Promise<QualityReport> {
      return request<QualityReport>('/internal/quality');
    },

    listReleases(): Promise<PublishedRelease[]> {
      return request<PublishedRelease[]>('/internal/releases');
    },

    archiveVenue(id: string): Promise<void> {
      return request(`/internal/venues/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    promoteRelease(payload: {
      country_code: string;
      version: string;
      dataset_id: string;
      country_id: string;
      source_id: string;
      observed_at: string;
      confidence: number;
      method: string;
    }): Promise<{ promoted_count: number; access_level: string }> {
      return request('/internal/releases/promote', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    publishRelease(payload: PublishReleasePayload): Promise<PublishedRelease> {
      return request<PublishedRelease>('/internal/releases/publish', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
  };
}
