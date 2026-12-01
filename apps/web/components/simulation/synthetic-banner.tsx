export const SYNTHETIC_BANNER_TEXT =
  'SYNTHETIC SIMULATION — not observed data. Counts are not real people.';

interface SyntheticBannerProps {
  variant?: 'page' | 'card';
  className?: string;
}

export function SyntheticBanner({
  variant = 'card',
  className = '',
}: SyntheticBannerProps) {
  if (variant === 'page') {
    return (
      <div
        role="note"
        aria-label="Synthetic simulation notice"
        className={`flex flex-wrap items-center justify-between gap-3 border border-amber-400/45 bg-amber-500/[0.08] px-4 py-3 text-amber-200 ${className}`}
      >
        <div className="flex items-center gap-2.5 text-xs font-medium tracking-[0.02em] sm:text-[13px]">
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 shrink-0 rounded-full border border-dashed border-amber-300 bg-amber-400/40"
          />
          <span>{SYNTHETIC_BANNER_TEXT}</span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-amber-300/80">
          data_kind: SYNTHETIC
        </span>
      </div>
    );
  }

  return (
    <div
      role="note"
      className={`flex items-center gap-2 border-b border-amber-400/25 bg-amber-500/[0.07] px-3.5 py-2 text-[11px] font-medium tracking-[0.01em] text-amber-200/95 ${className}`}
    >
      <span
        aria-hidden="true"
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300"
      />
      <span>{SYNTHETIC_BANNER_TEXT}</span>
    </div>
  );
}
