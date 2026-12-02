'use client';

import { Fragment, useMemo, useState } from 'react';
import type { SpatialPointFeature } from '@islegrid/maps';
import { PaginationBar } from '@/components/ui/pagination-bar';

type SortKey = 'name' | 'region' | 'category' | 'value';

interface AttributeTableProps {
  features: readonly SpatialPointFeature[];
  selectedId: string | null;
  onSelect: (feature: SpatialPointFeature) => void;
}

export function AttributeTable({
  features,
  selectedId,
  onSelect,
}: AttributeTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [ascending, setAscending] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const sorted = useMemo(() => {
    const copy = [...features];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return ascending ? cmp : -cmp;
    });
    return copy;
  }, [features, sortKey, ascending]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageSlice = useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize],
  );

  const toggleSort = (key: SortKey) => {
    setPage(1);
    if (sortKey === key) setAscending((v) => !v);
    else {
      setSortKey(key);
      setAscending(key === 'name');
    }
  };

  if (features.length === 0) {
    return (
      <div className="border border-white/12 p-6 text-sm text-neutral-500">
        No features match the active filters.
      </div>
    );
  }

  return (
    <div className="border border-white/12">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className="bg-black">
            <tr className="border-b border-white/15">
              {(
                [
                  ['name', 'Feature'],
                  ['region', 'Region'],
                  ['category', 'Category'],
                  ['value', 'Metric'],
                ] as const
              ).map(([key, label]) => (
                <th
                  key={key}
                  className="px-3.5 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-400"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(key)}
                    className="inline-flex items-center gap-1 hover:text-white"
                  >
                    {label}
                    {sortKey === key && (
                      <span aria-hidden="true">{ascending ? '↑' : '↓'}</span>
                    )}
                  </button>
                </th>
              ))}
              <th className="hidden px-3.5 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-400 sm:table-cell">
                Provenance
              </th>
              <th className="px-3.5 py-3 text-right font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-400">
                Record
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/8 text-xs">
            {pageSlice.map((feature) => {
              const isSelected = feature.id === selectedId;
              const isExpanded = expandedId === feature.id;
              return (
                <Fragment key={feature.id}>
                  <tr
                    onClick={() => onSelect(feature)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-white/10 text-white'
                        : 'text-neutral-300 hover:bg-white/[0.04]'
                    }`}
                  >
                    <td className="px-3.5 py-3 font-medium text-white">
                      {feature.name}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 text-neutral-400">
                      {feature.region}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 text-neutral-300">
                      {feature.category}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[11px] tabular-nums text-sky-300">
                      {feature.value.toLocaleString()} {feature.unit}
                    </td>
                    <td className="hidden whitespace-nowrap px-3.5 py-3 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400 sm:table-cell">
                      {feature.dataKind}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 text-right">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedId(isExpanded ? null : feature.id);
                        }}
                        className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400 underline-offset-4 hover:text-white hover:underline"
                      >
                        {isExpanded ? 'Hide' : 'Details'}
                      </button>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="bg-white/[0.02]">
                      <td colSpan={6} className="px-4 py-3.5">
                        <dl className="grid gap-x-6 gap-y-2 text-[11px] sm:grid-cols-4">
                          <div>
                            <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-neutral-500">
                              Record ID
                            </dt>
                            <dd className="mt-0.5 font-mono text-neutral-300">
                              {feature.id}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-neutral-500">
                              Date
                            </dt>
                            <dd className="mt-0.5 font-mono text-neutral-300">
                              {feature.date}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-neutral-500">
                              Coordinates (EPSG:4326)
                            </dt>
                            <dd className="mt-0.5 font-mono tabular-nums text-neutral-300">
                              {feature.coordinates[0].toFixed(4)},{' '}
                              {feature.coordinates[1].toFixed(4)}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-neutral-500">
                              Provenance
                            </dt>
                            <dd className="mt-0.5 font-mono uppercase text-neutral-300">
                              {feature.dataKind}
                            </dd>
                          </div>
                          {feature.notes && (
                            <div className="sm:col-span-4">
                              <dt className="font-mono text-[9px] uppercase tracking-[0.12em] text-neutral-500">
                                Notes
                              </dt>
                              <dd className="mt-0.5 leading-relaxed text-neutral-400">
                                {feature.notes}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <PaginationBar
        total={sorted.length}
        page={safePage}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(next) => {
          setPageSize(next);
          setPage(1);
        }}
      />
    </div>
  );
}
