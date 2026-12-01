'use client';

import { useId, useState, type ReactNode } from 'react';

export interface CollapsiblePanelProps {
  title: string;
  subtitle?: string;
  badge?: string;
  defaultOpen?: boolean;
  compact?: boolean;
  className?: string;
  children: ReactNode;
}

export function CollapsiblePanel({
  title,
  subtitle,
  badge,
  defaultOpen = false,
  compact = false,
  className = '',
  children,
}: CollapsiblePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();

  return (
    <section className={`border border-white/15 bg-black ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-4 text-left transition-colors hover:bg-white/[0.03] ${
          compact ? 'px-3.5 py-2.5' : 'px-5 py-4'
        }`}
      >
        <div className="min-w-0">
          <p className="eyebrow text-neutral-300">{title}</p>
          {subtitle && (
            <p className="mt-1 truncate text-xs text-neutral-500">{subtitle}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {badge && (
            <span className="border border-white/20 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-400">
              {badge}
            </span>
          )}
          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center border border-white/20 font-mono text-xs text-neutral-300"
          >
            {open ? '−' : '+'}
          </span>
        </div>
      </button>

      {open && (
        <div
          id={contentId}
          className={`border-t border-white/12 ${compact ? 'p-3.5' : 'p-5'}`}
        >
          {children}
        </div>
      )}
    </section>
  );
}
