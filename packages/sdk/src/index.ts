export const DATA_KINDS = ['observed', 'estimated', 'synthetic'] as const;
export type DataKind = (typeof DATA_KINDS)[number];
export interface HealthResponse {
  status: 'ok';
  service: 'islegrid-api';
}

export function createApiClient(
  baseUrl: string,
  fetcher: typeof fetch = fetch,
) {
  const root = baseUrl.replace(/\/+$/, '');
  return {
    async health(): Promise<HealthResponse> {
      const response = await fetcher(`${root}/health`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok)
        throw new Error(`API request failed (${response.status})`);
      const value: unknown = await response.json();
      if (
        typeof value !== 'object' ||
        value === null ||
        !('status' in value) ||
        value.status !== 'ok' ||
        !('service' in value) ||
        value.service !== 'islegrid-api'
      ) {
        throw new Error('Invalid API health response');
      }
      return { status: value.status, service: value.service };
    },
  };
}

export * from './internal';
export * from './intelligence';
export * from './festivals';
export * from './venue-3d';
export * from './v1';
export * from './mapping';
export * from './embed-protocol';
export * from './simulation';
