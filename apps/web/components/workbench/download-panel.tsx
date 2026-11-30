'use client';

import { useState } from 'react';
import {
  pointsToCsv,
  pointsToGeoJson,
  type SpatialPointFeature,
} from '@islegrid/maps';
import type { WorkbenchDataset } from '@/lib/workbench/datasets';
import { ProvenanceCard } from './provenance-card';

interface DownloadPanelProps {
  dataset: WorkbenchDataset;
  filteredPoints: readonly SpatialPointFeature[];
}

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function DownloadPanel({ dataset, filteredPoints }: DownloadPanelProps) {
  const [lastExport, setLastExport] = useState<string | null>(null);
  const canExport = dataset.downloadPermitted && filteredPoints.length > 0;

  const handleCsv = () => {
    if (!canExport) return;
    const csv = pointsToCsv(filteredPoints, {
      datasetId: dataset.id,
      source: dataset.source,
      license: dataset.license,
      crs: dataset.crs,
    });
    const filename = `${dataset.id}-${dataset.dataKind}.csv`;
    triggerDownload(csv, filename, 'text/csv;charset=utf-8');
    setLastExport(`${filename} (${filteredPoints.length} rows)`);
  };

  const handleGeoJson = () => {
    if (!canExport) return;
    const geojson = pointsToGeoJson(filteredPoints, {
      datasetId: dataset.id,
      title: dataset.title,
      source: dataset.source,
      license: dataset.license,
      collectionDate: dataset.collectionDate,
      coverage: dataset.coverage,
      methodology: dataset.methodology,
      dataKind: dataset.dataKind,
      crs: dataset.crs,
    });
    const filename = `${dataset.id}-${dataset.dataKind}.geojson`;
    triggerDownload(geojson, filename, 'application/geo+json;charset=utf-8');
    setLastExport(`${filename} (${filteredPoints.length} features)`);
  };

  return (
    <div className="space-y-6">
      <div className="border border-white/15 bg-black p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/12 pb-5">
          <div>
            <p className="eyebrow text-neutral-500">Export &amp; licensing</p>
            <h3 className="mt-2 text-xl font-medium tracking-[-0.02em] text-white">
              {dataset.title}
            </h3>
            <p className="mt-1.5 font-mono text-xs text-neutral-400">
              {filteredPoints.length} filtered{' '}
              {filteredPoints.length === 1 ? 'feature' : 'features'} ready ·{' '}
              {dataset.crs}
            </p>
          </div>
          <span
            className={`border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${
              dataset.downloadPermitted
                ? 'border-white text-white'
                : 'border-white/25 text-neutral-500'
            }`}
          >
            {dataset.downloadPermitted
              ? 'Downloads permitted'
              : 'Downloads restricted'}
          </span>
        </div>

        {!dataset.downloadPermitted ? (
          <div className="mt-5 border border-white/15 bg-white/5 p-4">
            <p className="text-sm font-medium text-white">
              Bulk download disabled by license
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-400">
              {dataset.downloadRestrictionReason ??
                'This dataset license does not permit CSV or GeoJSON export.'}
            </p>
          </div>
        ) : (
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!canExport}
              onClick={handleCsv}
              className="btn btn-light disabled:cursor-not-allowed disabled:opacity-40"
            >
              Download CSV ({filteredPoints.length})
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={handleGeoJson}
              className="btn btn-outline-dark disabled:cursor-not-allowed disabled:opacity-40"
            >
              Download GeoJSON ({filteredPoints.length})
            </button>
          </div>
        )}

        {lastExport && (
          <p role="status" className="mt-4 font-mono text-xs text-neutral-400">
            Exported {lastExport} with embedded provenance metadata.
          </p>
        )}
      </div>

      <ProvenanceCard dataset={dataset} />
    </div>
  );
}
