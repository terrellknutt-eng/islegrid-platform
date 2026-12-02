'use client';

interface PaginationBarProps {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: readonly number[];
}

export function PaginationBar({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50],
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/12 bg-black px-3.5 py-2.5 font-mono text-[11px] text-neutral-400">
      <span className="tabular-nums">
        Showing {start}–{end} of {total.toLocaleString()}
      </span>

      <div className="flex flex-wrap items-center gap-3">
        {onPageSizeChange && (
          <label className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.1em] text-neutral-500">
              Rows
            </span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="border border-white/20 bg-black px-2 py-0.5 text-[11px] text-white focus:border-white focus:outline-none"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPageChange(safePage - 1)}
            disabled={safePage <= 1}
            aria-label="Previous page"
            className="border border-white/20 px-2.5 py-1 text-white transition-colors hover:border-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            ← Prev
          </button>
          <span className="px-2 tabular-nums text-neutral-300">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(safePage + 1)}
            disabled={safePage >= totalPages}
            aria-label="Next page"
            className="border border-white/20 px-2.5 py-1 text-white transition-colors hover:border-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            Next →
          </button>
        </div>
      </div>
    </div>
  );
}
