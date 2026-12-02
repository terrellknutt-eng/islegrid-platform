'use client';

import { useMemo, useState } from 'react';
import type { CountrySummary, ExplorerCountryId } from '@/lib/explorer/types';

interface CountrySelectorProps {
  countries: readonly CountrySummary[];
  selectedId: ExplorerCountryId;
  onSelect: (id: ExplorerCountryId) => void;
  disabled?: boolean;
}

export function CountrySelector({
  countries,
  selectedId,
  onSelect,
  disabled = false,
}: CountrySelectorProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q),
    );
  }, [countries, query]);

  return (
    <>
      {/* Desktop rail */}
      <nav aria-label="Explorer countries" className="hidden lg:block">
        <div className="flex items-center justify-between border-b border-white/12 pb-3">
          <p className="eyebrow text-neutral-500">Markets</p>
          <span className="font-mono text-[11px] tabular-nums text-neutral-600">
            {String(filtered.length).padStart(2, '0')} /{' '}
            {String(countries.length).padStart(2, '0')}
          </span>
        </div>
        <div className="relative mt-3">
          <label htmlFor="country-market-search" className="sr-only">
            Search Caribbean markets
          </label>
          <input
            id="country-market-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter market or ISO…"
            className="w-full border border-white/15 bg-black px-3 py-1.5 font-mono text-xs text-white placeholder:text-neutral-600 focus:border-white focus:outline-none"
          />
        </div>
        <ul className="mt-2 divide-y divide-white/8">
          {filtered.length === 0 ? (
            <li className="py-4 text-xs text-neutral-500">
              No markets match &ldquo;{query}&rdquo;.
              <button
                type="button"
                onClick={() => setQuery('')}
                className="ml-2 font-mono text-[11px] text-white underline underline-offset-4"
              >
                Clear
              </button>
            </li>
          ) : (
            filtered.map((country) => {
              const selected = country.id === selectedId;
              const isActive = country.marketStatus === 'active';
              return (
                <li key={country.id}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => onSelect(country.id)}
                    className={`group flex w-full items-center justify-between gap-3 py-3.5 text-left transition-colors ${
                      selected
                        ? 'text-white'
                        : 'text-neutral-500 hover:text-neutral-200'
                    } ${disabled ? 'cursor-wait opacity-60' : ''}`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`h-px shrink-0 bg-current transition-all duration-300 ${
                          selected ? 'w-4' : 'w-0 group-hover:w-2'
                        }`}
                      />
                      <span className="truncate text-[0.9375rem] tracking-[-0.01em]">
                        {country.name}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] ${
                        isActive
                          ? 'text-white'
                          : selected
                            ? 'text-neutral-400'
                            : 'text-neutral-600'
                      }`}
                    >
                      {isActive ? 'Active' : 'Soon'}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </nav>

      {/* Mobile selector */}
      <div className="lg:hidden">
        <label className="block">
          <span className="eyebrow mb-2 block text-neutral-500">
            Select country ({countries.length} markets)
          </span>
          <select
            value={selectedId}
            disabled={disabled}
            onChange={(event) =>
              onSelect(event.target.value as ExplorerCountryId)
            }
            className="select-minimal w-full"
          >
            {countries.map((country) => (
              <option key={country.id} value={country.id}>
                {country.name} —{' '}
                {country.marketStatus === 'active'
                  ? 'Active market'
                  : 'Coming soon'}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
}
