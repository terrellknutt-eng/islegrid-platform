import type { WorkbenchDataset } from '@/lib/workbench/datasets';

export function ProvenanceCard({ dataset }: { dataset: WorkbenchDataset }) {
  return (
    <section
      aria-label="Dataset provenance metadata"
      className="border border-white/15 bg-black p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-3">
        <p className="eyebrow text-neutral-400">Dataset provenance</p>
        <span
          className={`border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${
            dataset.dataKind === 'observed'
              ? 'border-white bg-white text-black'
              : 'border-white/30 text-neutral-200'
          }`}
        >
          {dataset.dataKind}
        </span>
      </div>

      {dataset.fixtureBanner && (
        <p className="mt-4 border-l-2 border-white/50 bg-white/5 px-3 py-2 text-xs leading-relaxed text-neutral-200">
          {dataset.fixtureBanner}
        </p>
      )}

      <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <dt className="eyebrow text-neutral-600">Source</dt>
          <dd className="mt-1.5 text-xs leading-relaxed text-neutral-200">
            {dataset.source}
          </dd>
        </div>
        <div>
          <dt className="eyebrow text-neutral-600">License</dt>
          <dd className="mt-1.5 text-xs leading-relaxed text-neutral-200">
            {dataset.license}
          </dd>
        </div>
        <div>
          <dt className="eyebrow text-neutral-600">Collection date</dt>
          <dd className="mt-1.5 font-mono text-xs text-neutral-300">
            {dataset.collectionDate}
          </dd>
        </div>
        <div>
          <dt className="eyebrow text-neutral-600">Geographic coverage</dt>
          <dd className="mt-1.5 text-xs leading-relaxed text-neutral-300">
            {dataset.coverage}
          </dd>
        </div>
        <div>
          <dt className="eyebrow text-neutral-600">CRS</dt>
          <dd className="mt-1.5 font-mono text-xs text-neutral-300">
            {dataset.crs}
          </dd>
        </div>
        <div>
          <dt className="eyebrow text-neutral-600">Classification</dt>
          <dd className="mt-1.5 font-mono text-xs uppercase text-neutral-200">
            {dataset.dataKind}
          </dd>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <dt className="eyebrow text-neutral-600">Methodology</dt>
          <dd className="mt-1.5 text-xs leading-relaxed text-neutral-400">
            {dataset.methodology}
          </dd>
        </div>
      </dl>
    </section>
  );
}
