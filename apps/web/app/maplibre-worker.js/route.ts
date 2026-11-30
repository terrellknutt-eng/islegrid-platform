import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const dynamic = 'force-static';

function readWorkerSource(): string {
  const candidates = [
    resolve(
      process.cwd(),
      '../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs',
    ),
    resolve(
      process.cwd(),
      'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs',
    ),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate, 'utf8');
    }
  }
  throw new Error('MapLibre GL JS worker bundle not found in node_modules');
}

export function GET() {
  const source = readWorkerSource();
  return new Response(source, {
    status: 200,
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
