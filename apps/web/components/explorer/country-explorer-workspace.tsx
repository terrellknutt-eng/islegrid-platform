'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CountryDashboard } from './country-dashboard';
import { CountrySelector } from './country-selector';
import { createLiveExplorerClient } from '@/lib/explorer/api-client';
import {
  COUNTRY_MARKET_CONFIG,
  isExplorerCountryId,
} from '@/lib/explorer/config';
import {
  EXPLORER_COUNTRY_IDS,
  type CountryDashboardResponse,
  type CountryExplorerClient,
  type CountrySummary,
  type ExplorerCountryId,
} from '@/lib/explorer/types';
import { getTerritory } from '@/lib/geo/caribbean';
import { onTerritorySelected } from '@/lib/territory-selection';

interface CountryExplorerWorkspaceProps {
  initialCountryId?: ExplorerCountryId;
  client?: CountryExplorerClient;
  /** When true, syncs the selected country with the `?country=` query param. */
  syncUrl?: boolean;
}

const INITIAL_SUMMARIES: CountrySummary[] = EXPLORER_COUNTRY_IDS.map((id) => {
  const territory = getTerritory(id);
  const config = COUNTRY_MARKET_CONFIG[id];
  return {
    id,
    iso: territory?.iso ?? '',
    name: territory?.name ?? id,
    group: territory?.group ?? '',
    constitutionalStatus: territory?.status ?? '',
    marketStatus: config.marketStatus,
    availableDatasetCount: config.datasets.filter(
      (d) => d.availability === 'available',
    ).length,
    lastUpdated: config.lastUpdated,
  };
});

export function CountryExplorerWorkspace({
  initialCountryId = 'JAM',
  client,
  syncUrl = false,
}: CountryExplorerWorkspaceProps) {
  const [selectedId, setSelectedId] =
    useState<ExplorerCountryId>(initialCountryId);
  const [countries, setCountries] =
    useState<CountrySummary[]>(INITIAL_SUMMARIES);
  const [dashboard, setDashboard] = useState<CountryDashboardResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestSeq, setRequestSeq] = useState(0);

  const activeClient = useMemo(
    () => client ?? createLiveExplorerClient(),
    [client],
  );

  // Hydrate country summaries from the live /v1/countries endpoint.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    activeClient
      .listCountries(controller.signal)
      .then((items) => {
        if (active && items.length > 0) setCountries(items);
      })
      .catch(() => {
        // Observed Natural Earth 1:10m fallback summaries remain in place.
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeClient]);

  // Listen for territory clicks from the hero map on the landing page.
  useEffect(
    () =>
      onTerritorySelected((id) => {
        if (isExplorerCountryId(id)) setSelectedId(id);
      }),
    [],
  );

  const handleSelect = useCallback(
    (id: ExplorerCountryId) => {
      setSelectedId(id);
      if (syncUrl) {
        const iso = getTerritory(id)?.iso ?? id;
        const url = new URL(window.location.href);
        url.searchParams.set('country', iso);
        window.history.replaceState(null, '', url.toString());
      }
    },
    [syncUrl],
  );

  const position = EXPLORER_COUNTRY_IDS.indexOf(selectedId);
  const handleStep = useCallback(
    (delta: number) => {
      const n = EXPLORER_COUNTRY_IDS.length;
      const next = EXPLORER_COUNTRY_IDS[(position + delta + n) % n];
      if (next) handleSelect(next);
    },
    [position, handleSelect],
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const result = await activeClient.getCountryDashboard(
          selectedId,
          controller.signal,
        );
        if (!active) return;
        setDashboard(result);
        setLoading(false);
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unexpected error loading country dashboard.',
        );
        setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeClient, selectedId, requestSeq]);

  const handleRetry = useCallback(() => {
    setRequestSeq((seq) => seq + 1);
  }, []);

  const positionLabel = `${String(position + 1).padStart(2, '0')} / ${String(
    EXPLORER_COUNTRY_IDS.length,
  ).padStart(2, '0')}`;

  return (
    <div className="grid gap-10 lg:grid-cols-12 lg:gap-10">
      <div className="lg:col-span-3">
        <CountrySelector
          countries={countries}
          selectedId={selectedId}
          onSelect={handleSelect}
        />
      </div>
      <div className="lg:col-span-9">
        <CountryDashboard
          dashboard={dashboard}
          loading={loading}
          error={error}
          selectedId={selectedId}
          positionLabel={positionLabel}
          onStep={handleStep}
          onSelectCountry={handleSelect}
          onRetry={handleRetry}
        />
      </div>
    </div>
  );
}
