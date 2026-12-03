'use client';

// Minimal cross-component store for the selected territory, so a click on
// the hero map can open the same territory in the explorer.
type Listener = (id: string) => void;
const listeners = new Set<Listener>();

export function selectTerritory(id: string): void {
  listeners.forEach((listener) => listener(id));
}

export function onTerritorySelected(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
