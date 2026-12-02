'use client';

export interface FilterChip {
  id: string;
  label: string;
  value: string;
  onRemove: () => void;
}

interface FilterChipsBarProps {
  chips: readonly FilterChip[];
  onResetAll?: () => void;
  summary?: string;
}

export function FilterChipsBar({
  chips,
  onResetAll,
  summary,
}: FilterChipsBarProps) {
  if (chips.length === 0 && !summary) return null;

  return (
    <div
      aria-label="Active filters"
      className="flex flex-wrap items-center justify-between gap-2 border border-white/12 bg-white/[0.02] px-3.5 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        {chips.length > 0 ? (
          <>
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
              Active
            </span>
            {chips.map((chip) => (
              <span
                key={chip.id}
                className="inline-flex items-center gap-1.5 border border-white/25 bg-black px-2 py-0.5 font-mono text-[11px] text-white"
              >
                <span className="text-neutral-400">{chip.label}:</span>
                <span>{chip.value}</span>
                <button
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={`Remove ${chip.label} filter ${chip.value}`}
                  className="ml-0.5 text-neutral-400 transition-colors hover:text-white"
                >
                  ×
                </button>
              </span>
            ))}
          </>
        ) : (
          <span className="font-mono text-[11px] text-neutral-500">
            No filters applied
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        {summary && (
          <span className="font-mono text-[11px] tabular-nums text-neutral-400">
            {summary}
          </span>
        )}
        {chips.length > 0 && onResetAll && (
          <button
            type="button"
            onClick={onResetAll}
            className="border border-white/20 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-300 transition-colors hover:border-white hover:text-white"
          >
            Reset all
          </button>
        )}
      </div>
    </div>
  );
}
