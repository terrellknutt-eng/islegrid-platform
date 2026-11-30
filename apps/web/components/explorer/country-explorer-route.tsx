'use client';

import { useSearchParams } from 'next/navigation';
import { CountryExplorerWorkspace } from './country-explorer-workspace';
import { resolveExplorerCountryId } from '@/lib/explorer/config';

// Keep query-dependent rendering in the browser so the route can be exported.
export function CountryExplorerRoute() {
  const params = useSearchParams();
  const countryId =
    resolveExplorerCountryId(params.get('country') ?? undefined) ?? 'JAM';
  return <CountryExplorerWorkspace initialCountryId={countryId} syncUrl />;
}
