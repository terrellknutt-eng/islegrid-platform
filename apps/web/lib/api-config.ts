/** Shared runtime configuration for ISLE GRID web clients and map workers. */

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:8000';

export const MAPLIBRE_WORKER_URL = '/maplibre-worker.js';
