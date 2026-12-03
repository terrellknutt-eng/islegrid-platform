'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { TERRITORIES } from '@/lib/geo/caribbean';
import { DotMatrixEngine, type MatrixView } from '@/lib/geo/dot-matrix-engine';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(callback: () => void) {
  const media = window.matchMedia(REDUCED_QUERY);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
}

interface DotMatrixCanvasProps {
  view: MatrixView;
  label: string;
  className?: string;
  padding?: number;
  density?: number;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  /** Receives the engine after mount and whenever the layout changes. */
  onLayout?: (engine: DotMatrixEngine) => void;
}

export function DotMatrixCanvas({
  view,
  label,
  className,
  padding,
  density,
  onHover,
  onSelect,
  onLayout,
}: DotMatrixCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<DotMatrixEngine | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const callbacks = useRef({ onHover, onLayout, onSelect });
  const viewRef = useRef(view);

  useEffect(() => {
    callbacks.current = { onHover, onLayout, onSelect };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: DotMatrixEngine;
    try {
      engine = new DotMatrixEngine(canvas, {
        territories: TERRITORIES,
        reducedMotion,
        padding,
        density,
        onHover: (id) => callbacks.current.onHover?.(id),
        onLayout: () => callbacks.current.onLayout?.(engine),
      });
    } catch {
      return; // Canvas unsupported: the text alternative remains.
    }
    engineRef.current = engine;
    engine.setView(viewRef.current);
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [reducedMotion, padding, density]);

  useEffect(() => {
    viewRef.current = view;
    engineRef.current?.setView(view);
  }, [view]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={className}
      style={{ touchAction: 'pan-y' }}
      onClick={(event) => {
        const id = engineRef.current?.hitTest(event.clientX, event.clientY);
        if (id) callbacks.current.onSelect?.(id);
      }}
    />
  );
}
