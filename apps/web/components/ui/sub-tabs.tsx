'use client';

import type { KeyboardEvent } from 'react';

export interface SubTabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface SubTabsProps<T extends string> {
  label: string;
  options: readonly SubTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}

export function SubTabs<T extends string>({
  label,
  options,
  value,
  onChange,
  className = '',
}: SubTabsProps<T>) {
  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (options.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = options.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const next = options[nextIdx];
      if (next) onChange(next.id);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={`flex flex-wrap items-center gap-1 border-b border-white/12 ${className}`}
    >
      {options.map((opt, idx) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative -mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium tracking-[0.01em] transition-colors ${
              active
                ? 'border-white text-white'
                : 'border-transparent text-neutral-400 hover:border-white/30 hover:text-neutral-200'
            }`}
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  active ? 'text-neutral-300' : 'text-neutral-500'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
