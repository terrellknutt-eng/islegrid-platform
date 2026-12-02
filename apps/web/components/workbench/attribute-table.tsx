'use client';

import { useMemo, useState } from 'react';
import type { SpatialPointFeature } from '@islegrid/maps';
import { PaginationBar } from '@/components/ui/pagination-bar';

type SortKey = 'id' | 'name' | 'region' | 'category' | 'date' | 'value';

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
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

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
      setAscending(key === 'name' || key === 'id');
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
      <div className="max-h-[340px] overflow-auto">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-black">
            <tr className="border-b border-white/20">
              {(
                [
                  ['id', 'ID'],
                  ['name', 'Feature'],
                  ['region', 'Region'],
                  ['category', 'Category'],
                  ['date', 'Date'],
                  ['value', 'Value'],
                ] as const
              ).map(([key, label]) => (
                <th
                  key={key}
                  className="px-3 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-400"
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
              <th className="px-3 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-400">
                Provenance
              </th>
              <th className="px-3 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-400">
                Lon, Lat
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/8 text-xs">
            {pageSlice.map((feature) => {
              const isSelected = feature.id === selectedId;
              return (
                <tr
                  key={feature.id}
                  onClick={() => onSelect(feature)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-white/12 text-white'
                      : 'text-neutral-300 hover:bg-white/5'
                  }`}
                >
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-neutral-400">
                    {feature.id}
                  </td>
                  <td className="px-3 py-2.5 font-medium text-white">
                    {feature.name}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-neutral-400">
                    {feature.region}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-neutral-300">
                    {feature.category}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-neutral-400">
                    {feature.date}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-sky-300">
                    {feature.value} {feature.unit}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
                    {feature.dataKind}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-neutral-500">
                    {feature.coordinates[0].toFixed(3)},{' '}
                    {feature.coordinates[1].toFixed(3)}
                  </td>
                </tr>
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
