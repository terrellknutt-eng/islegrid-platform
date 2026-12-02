import { ApiHttpError } from './internal';

export interface SimulationRunSummary {
  id: string;
  scenario_id: string;
  scenario_name: string;
  seed: number;
  generated_at: string;
  qc_passed: boolean;
  data_kind: 'SYNTHETIC';
  synthetic: true;
}

export interface SimulationDownloadArtifact {
  filename: string;
  content_type: string;
  description: string;
  url: string;
}

export interface SimulationScheduleWindow {
  from_min: number;
  to_min: number;
  rate_per_min: number;
}

export interface SimulationGateParam {
  id: string;
  at: [number, number];
  servers: number;
  service_rate_per_min: number;
}

export interface SimulationParkingParam {
  id: string;
  at: [number, number];
  capacity_cars: number;
}

export interface SimulationBandParam {
  id: string;
  start_min: number;
  speed_m_per_min: number;
  length_m: number;
}

export interface SimulationSummary {
  banner: string;
  data_kind: 'SYNTHETIC';
  synthetic: true;
  generated_at: string;
  scenario: {
    id: string;
    name: string;
    origin_lon: number;
    origin_lat: number;
    seed: number;
    start: string;
    duration_min: number;
    bin_min: number;
    h3_resolution: number;
    walk_speed_mps?: [number, number];
  };
  quality: {
    passed: boolean;
    checks: Record<string, boolean>;
    totals: {
      arrivals: number;
      entries: number;
      exits: number;
      refused_parking_people: number;
      inside_or_queued_at_end: number;
    };
  };
  parameters: {
    arrivals?: {
      schedule?: SimulationScheduleWindow[];
      car_share?: number;
      people_per_car?: number;
      dwell_min?: [number, number];
    };
    gates?: SimulationGateParam[];
    parking?: SimulationParkingParam[];
    route?: {
      coords?: [number, number][];
      bands?: SimulationBandParam[];
    };
  };
}

export interface SimulationTimeBin {
  bin: number;
  bin_start: string;
  arrivals: number;
  arrivals_by_car: number;
  refused_parking: number;
  data_kind: 'SYNTHETIC';
  synthetic: true;
  [metric: string]: number | string | boolean;
}

export interface SimulationTimeseries {
  banner: string;
  data_kind: 'SYNTHETIC';
  synthetic: true;
  bin_min: number;
  series: SimulationTimeBin[];
}

export interface SimulationRunResponse {
  run_id: string;
  scenario_id: string;
  banner: string;
  data_kind: 'SYNTHETIC';
  synthetic: true;
  summary: SimulationSummary;
  timeseries: SimulationTimeseries;
  layers: {
    path_flows: Record<string, unknown>;
    density_h3: Record<string, unknown>;
    gates: Record<string, unknown>;
    route_progression: Record<string, unknown>;
  };
  downloads: SimulationDownloadArtifact[];
}

/**
 * @deprecated Public synthetic simulation was retired under DATA_POLICY.md (Rev 03).
 * `/simulation/*` is unmounted in production (returns 404), and `simulation.ts` is
 * excluded from packaged `@islegrid/sdk` (`>=0.3.0`) npm tarballs. Retained in the
 * monorepo solely for isolated research and unit tests.
 */
export function createSimulationClient(
  baseUrl: string,
  fetcher: typeof fetch = fetch,
) {
  const root = baseUrl.replace(/\/+$/, '');

  async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
    const res = await fetcher(`${root}${path}`, {
      signal: signal ?? AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      let detail = `Simulation API request failed (${res.status})`;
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
    listRuns(signal?: AbortSignal): Promise<SimulationRunSummary[]> {
      return getJson<SimulationRunSummary[]>('/simulation/runs', signal);
    },

    getLatestRun(signal?: AbortSignal): Promise<SimulationRunResponse> {
      return getJson<SimulationRunResponse>('/simulation/runs/latest', signal);
    },

    getRun(
      runId: string,
      signal?: AbortSignal,
    ): Promise<SimulationRunResponse> {
      return getJson<SimulationRunResponse>(
        `/simulation/runs/${encodeURIComponent(runId)}`,
        signal,
      );
    },

    downloadUrl(artifactUrl: string): string {
      return `${root}${artifactUrl}`;
    },
  };
}
