'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ApiHttpError,
  createSimulationClient,
  type SimulationRunResponse,
  type SimulationRunSummary,
} from '@islegrid/sdk';
import { API_BASE_URL } from '@/lib/api-config';
import { SubTabs } from '@/components/ui/sub-tabs';
import { SyntheticBanner } from './synthetic-banner';

const SimulationMap = dynamic(
  () => import('./simulation-map').then((m) => m.SimulationMap),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="h-[460px] border border-white/12 bg-neutral-950 motion-safe:animate-pulse"
      />
    ),
  },
);

const SimulationCharts = dynamic(
  () => import('./simulation-charts').then((m) => m.SimulationCharts),
  { ssr: false },
);
const nf = new Intl.NumberFormat('en-US');

function formatClock(iso: string): string {
  const match = /T(\d{2}:\d{2})/.exec(iso);
  return match?.[1] ?? iso;
}

export function SimulationDashboard() {
  const client = useMemo(() => createSimulationClient(API_BASE_URL), []);

  const [runs, setRuns] = useState<SimulationRunSummary[]>([]);
  const [requestedRunId, setRequestedRunId] = useState<string | null>(null);
  const [run, setRun] = useState<SimulationRunResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [emptyMessage, setEmptyMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [selectedBin, setSelectedBin] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [metaTab, setMetaTab] = useState<'qc' | 'params' | 'downloads'>('qc');

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function fetchRun() {
      try {
        const [runList, payload] = await Promise.all([
          client.listRuns(controller.signal),
          requestedRunId
            ? client.getRun(requestedRunId, controller.signal)
            : client.getLatestRun(controller.signal),
        ]);
        if (!active || controller.signal.aborted) return;
        setRuns(runList);
        setRun(payload);
        setSelectedBin(0);
        setIsPlaying(false);
        setEmptyMessage(null);
        setError(null);
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (err instanceof ApiHttpError && err.status === 503) {
          setRun(null);
          setEmptyMessage(err.message);
          setError(null);
        } else {
          setRun(null);
          setEmptyMessage(null);
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load synthetic simulation outputs.',
          );
        }
      } finally {
        if (active && !controller.signal.aborted) setLoading(false);
      }
    }

    void fetchRun();
    return () => {
      active = false;
      controller.abort();
    };
  }, [client, requestedRunId, reloadSeq]);

  const handleSelectRun = (nextRunId: string) => {
    setLoading(true);
    setError(null);
    setEmptyMessage(null);
    setRequestedRunId(nextRunId || null);
  };

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    setEmptyMessage(null);
    setReloadSeq((n) => n + 1);
  };

  const totalBins = run?.timeseries.series.length ?? 0;

  useEffect(() => {
    if (!isPlaying || totalBins <= 1) return;
    const timer = window.setInterval(() => {
      setSelectedBin((prev) => (prev + 1 >= totalBins ? 0 : prev + 1));
    }, 650);
    return () => window.clearInterval(timer);
  }, [isPlaying, totalBins]);

  const activeBin = run?.timeseries.series[selectedBin] ?? null;

  const gateIds = useMemo(
    () => (run?.summary.parameters.gates ?? []).map((g) => g.id),
    [run],
  );

  const binEntries = useMemo(() => {
    if (!activeBin) return 0;
    return gateIds.reduce(
      (acc, id) => acc + Number(activeBin[`${id}_entries`] ?? 0),
      0,
    );
  }, [activeBin, gateIds]);

  const binExits = useMemo(() => {
    if (!activeBin) return 0;
    return gateIds.reduce(
      (acc, id) => acc + Number(activeBin[`${id}_exits`] ?? 0),
      0,
    );
  }, [activeBin, gateIds]);

  return (
    <div className="space-y-8">
      {/* Permanent top banner */}
      <SyntheticBanner variant="page" />

      {/* Run selector & status toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-white/12 bg-black px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="simulation-run-select"
            className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-400"
          >
            Simulation run
          </label>
          <select
            id="simulation-run-select"
            value={requestedRunId ?? run?.run_id ?? ''}
            disabled={loading || runs.length === 0}
            onChange={(e) => handleSelectRun(e.target.value)}
            className="border border-white/20 bg-black px-3 py-1.5 font-mono text-xs text-white focus:border-white focus:outline-none disabled:opacity-50"
          >
            {runs.length === 0 ? (
              <option value="">No synthetic runs available</option>
            ) : (
              runs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.id} · seed {item.seed} ·{' '}
                  {item.qc_passed ? 'QC PASS' : 'QC FAIL'}
                </option>
              ))
            )}
          </select>
        </div>

        {run && (
          <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-neutral-400">
            <span>
              Scenario:{' '}
              <strong className="font-medium text-white">
                {run.summary.scenario.name}
              </strong>
            </span>
            <span>
              Seed:{' '}
              <strong className="font-medium text-white">
                {run.summary.scenario.seed}
              </strong>
            </span>
            <span
              className={`border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                run.summary.quality.passed
                  ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-400/40 bg-red-500/10 text-red-300'
              }`}
            >
              QC {run.summary.quality.passed ? 'PASSED' : 'FAILED'}
            </span>
          </div>
        )}
      </div>

      {/* Loading state */}
      {loading && (
        <div
          role="status"
          aria-live="polite"
          className="grid gap-4 border border-white/12 bg-black p-8"
        >
          <div className="h-4 w-56 animate-pulse bg-white/10" />
          <div className="h-[360px] w-full animate-pulse bg-white/[0.04]" />
          <p className="font-mono text-xs text-neutral-500">
            Loading synthetic simulation run from {API_BASE_URL}…
          </p>
        </div>
      )}

      {/* Empty state (503 / no run generated yet) */}
      {!loading && emptyMessage && (
        <div
          role="status"
          className="border border-white/15 bg-black p-8 text-neutral-300"
        >
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-300">
            No synthetic run found
          </p>
          <h2 className="mt-2 text-lg font-medium text-white">
            Generate the demo synthetic simulation first
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-neutral-400">
            {emptyMessage}
          </p>
          <pre className="mt-4 overflow-x-auto border border-white/12 bg-white/[0.03] px-4 py-3 font-mono text-xs text-white">
            npm run simulate:demo
          </pre>
          <button
            type="button"
            onClick={handleRetry}
            className="mt-5 border border-white bg-white px-4 py-2 text-xs font-medium text-black transition-colors hover:bg-neutral-200"
          >
            Check again
          </button>
        </div>
      )}

      {/* Error state */}
      {!loading && error && (
        <div
          role="alert"
          className="border border-red-400/35 bg-red-500/[0.06] p-8 text-neutral-200"
        >
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-red-300">
            Simulation API error
          </p>
          <p className="mt-2 text-sm text-neutral-300">{error}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="mt-5 border border-white/30 px-4 py-2 text-xs font-medium text-white transition-colors hover:border-white hover:bg-white hover:text-black"
          >
            Retry request
          </button>
        </div>
      )}

      {/* Active run content */}
      {!loading && run && (
        <>
          {/* Totals KPI strip */}
          <section
            aria-label="Simulated run totals"
            className="grid gap-px border border-white/12 bg-white/12 sm:grid-cols-2 lg:grid-cols-5"
          >
            {[
              {
                label: 'Simulated arrivals',
                value: nf.format(run.summary.quality.totals.arrivals),
                note: 'total synthetic agents generated',
              },
              {
                label: 'Simulated entries',
                value: nf.format(run.summary.quality.totals.entries),
                note: 'processed across all gates',
              },
              {
                label: 'Simulated exits',
                value: nf.format(run.summary.quality.totals.exits),
                note: 'departed before horizon end',
              },
              {
                label: 'Refused parking (sim.)',
                value: nf.format(
                  run.summary.quality.totals.refused_parking_people,
                ),
                note: 'car arrivals diverted when lots full',
              },
              {
                label: 'Inside / queued at end',
                value: nf.format(
                  run.summary.quality.totals.inside_or_queued_at_end,
                ),
                note: 'remaining at simulation end',
              },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-black p-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                  {kpi.label}
                </p>
                <p className="mt-2 font-mono text-2xl font-medium tabular-nums text-white">
                  {kpi.value}
                </p>
                <p className="mt-1 text-[11px] text-neutral-500">{kpi.note}</p>
              </div>
            ))}
          </section>

          {/* Time slider & playback controls */}
          <section
            aria-label="Simulation time controls"
            className="border border-white/12 bg-black p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-pressed={isPlaying}
                  aria-label={
                    isPlaying
                      ? 'Pause time bin playback'
                      : 'Play time bin playback'
                  }
                  className="inline-flex h-9 min-w-[88px] items-center justify-center gap-2 border border-white bg-white px-3.5 font-mono text-xs font-medium text-black transition-colors hover:bg-neutral-200 focus:outline-none focus:ring-2 focus:ring-amber-300"
                >
                  <span aria-hidden="true">{isPlaying ? '❚❚' : '▶'}</span>
                  {isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setSelectedBin((b) => Math.max(0, b - 1));
                  }}
                  disabled={selectedBin <= 0}
                  aria-label="Previous time bin"
                  className="h-9 border border-white/20 px-3 font-mono text-xs text-white transition-colors hover:border-white/50 disabled:opacity-35"
                >
                  ← Prev
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setSelectedBin((b) => Math.min(totalBins - 1, b + 1));
                  }}
                  disabled={selectedBin >= totalBins - 1}
                  aria-label="Next time bin"
                  className="h-9 border border-white/20 px-3 font-mono text-xs text-white transition-colors hover:border-white/50 disabled:opacity-35"
                >
                  Next →
                </button>
              </div>

              {activeBin && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs text-neutral-300">
                  <span>
                    Bin{' '}
                    <strong className="text-white">
                      {activeBin.bin} / {Math.max(0, totalBins - 1)}
                    </strong>
                  </span>
                  <span>
                    Window:{' '}
                    <strong className="text-amber-300">
                      {formatClock(activeBin.bin_start)}
                    </strong>{' '}
                    ({run.timeseries.bin_min} min)
                  </span>
                  <span>
                    Sim. arrivals:{' '}
                    <strong className="text-white">
                      {nf.format(activeBin.arrivals)}
                    </strong>
                  </span>
                  <span>
                    Sim. entries / exits:{' '}
                    <strong className="text-white">
                      {nf.format(binEntries)} / {nf.format(binExits)}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4">
              <label htmlFor="simulation-bin-slider" className="sr-only">
                Select simulation time bin
              </label>
              <input
                id="simulation-bin-slider"
                type="range"
                min={0}
                max={Math.max(0, totalBins - 1)}
                step={1}
                value={selectedBin}
                aria-valuetext={
                  activeBin
                    ? `Bin ${activeBin.bin}, ${formatClock(activeBin.bin_start)}`
                    : undefined
                }
                onChange={(e) => {
                  setIsPlaying(false);
                  setSelectedBin(Number(e.target.value));
                }}
                className="h-2 w-full cursor-pointer accent-amber-400"
              />
              <div className="mt-1.5 flex justify-between font-mono text-[10px] text-neutral-500">
                <span>
                  {run.timeseries.series[0]?.bin_start
                    ? formatClock(run.timeseries.series[0].bin_start)
                    : '00:00'}
                </span>
                <span>
                  {(() => {
                    const mid =
                      run.timeseries.series[Math.floor(totalBins / 2)];
                    return mid ? formatClock(mid.bin_start) : '';
                  })()}
                </span>
                <span>
                  {(() => {
                    const last = run.timeseries.series[totalBins - 1];
                    return last ? formatClock(last.bin_start) : '';
                  })()}
                </span>
              </div>
            </div>
          </section>

          {/* Spatial map */}
          <SimulationMap run={run} selectedBin={selectedBin} />

          {/* Analytical charts */}
          <SimulationCharts run={run} selectedBin={selectedBin} />

          {/* QC checks, Scenario parameters, Downloads & Calibration note */}
          <section
            aria-label="Simulation quality, parameters and downloads"
            className="space-y-5"
          >
            <SubTabs
              label="Simulation technical details"
              value={metaTab}
              onChange={setMetaTab}
              options={[
                {
                  id: 'qc',
                  label: 'QC Checks & Calibration',
                  count: Object.keys(run.summary.quality.checks).length,
                },
                { id: 'params', label: 'Scenario Parameters' },
                {
                  id: 'downloads',
                  label: 'Permitted Downloads',
                  count: run.downloads.length,
                },
              ]}
            />
            <div className="grid gap-6 lg:grid-cols-2">
              {/* QC checks */}
              {metaTab === 'qc' && (
                <div className="border border-white/12 bg-black p-5">
                  <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <h2 className="text-sm font-medium text-white">
                      Quality Control Checks
                    </h2>
                    <span
                      className={`font-mono text-[11px] uppercase ${
                        run.summary.quality.passed
                          ? 'text-emerald-300'
                          : 'text-red-300'
                      }`}
                    >
                      {run.summary.quality.passed
                        ? 'All passed'
                        : 'Check failed'}
                    </span>
                  </div>
                  <ul className="mt-4 divide-y divide-white/8 text-xs">
                    {Object.entries(run.summary.quality.checks).map(
                      ([checkName, passed]) => (
                        <li
                          key={checkName}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <span className="font-mono text-neutral-300">
                            {checkName}
                          </span>
                          <span
                            className={`border px-2 py-0.5 font-mono text-[10px] uppercase ${
                              passed
                                ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300'
                                : 'border-red-400/35 bg-red-500/10 text-red-300'
                            }`}
                          >
                            {passed ? 'PASS' : 'FAIL'}
                          </span>
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              )}

              {/* Scenario parameters */}
              {metaTab === 'params' && (
                <div className="border border-white/12 bg-black p-5 lg:col-span-2">
                  <h2 className="border-b border-white/10 pb-3 text-sm font-medium text-white">
                    Scenario Parameters
                  </h2>
                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-neutral-500">
                        Seed
                      </dt>
                      <dd className="mt-0.5 font-mono text-white">
                        {run.summary.scenario.seed}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-neutral-500">
                        Horizon / Bin
                      </dt>
                      <dd className="mt-0.5 font-mono text-white">
                        {run.summary.scenario.duration_min} min /{' '}
                        {run.summary.scenario.bin_min} min
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-neutral-500">
                        Start timestamp
                      </dt>
                      <dd className="mt-0.5 font-mono text-white">
                        {run.summary.scenario.start}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10px] uppercase text-neutral-500">
                        Car share / occupancy
                      </dt>
                      <dd className="mt-0.5 font-mono text-white">
                        {Math.round(
                          (run.summary.parameters.arrivals?.car_share ?? 0) *
                            100,
                        )}
                        % ·{' '}
                        {run.summary.parameters.arrivals?.people_per_car ?? '—'}{' '}
                        people/car
                      </dd>
                    </div>
                  </dl>

                  {run.summary.parameters.arrivals?.schedule && (
                    <div className="mt-4 border-t border-white/10 pt-3">
                      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                        Arrival schedule (sim. agents/min)
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {run.summary.parameters.arrivals.schedule.map(
                          (w, idx) => (
                            <span
                              key={idx}
                              className="border border-white/12 px-2 py-1 font-mono text-[11px] text-neutral-300"
                            >
                              {w.from_min}–{w.to_min}m: {w.rate_per_min}/min
                            </span>
                          ),
                        )}
                      </div>
                    </div>
                  )}

                  <div className="mt-4 grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-2">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                        Gates
                      </p>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-neutral-300">
                        {(run.summary.parameters.gates ?? []).map((g) => (
                          <li key={g.id}>
                            {g.id}: {g.servers} servers ×{' '}
                            {g.service_rate_per_min}
                            /min
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
                        Parking capacities
                      </p>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-neutral-300">
                        {(run.summary.parameters.parking ?? []).map((p) => (
                          <li key={p.id}>
                            {p.id}: {nf.format(p.capacity_cars)} cars
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {/* File downloads */}
              {metaTab === 'downloads' && (
                <div className="border border-white/12 bg-black p-5 lg:col-span-2">
                  <h2 className="border-b border-white/10 pb-3 text-sm font-medium text-white">
                    Permitted Artifact Downloads
                  </h2>
                  <p className="mt-2 text-xs text-neutral-500">
                    Direct exports from{' '}
                    <code className="text-neutral-300">
                      data/synthetic/simulations/
                    </code>
                    . Every exported record is labelled{' '}
                    <code className="text-amber-300">data_kind: SYNTHETIC</code>
                    .
                  </p>
                  <ul className="mt-4 divide-y divide-white/8 text-xs">
                    {run.downloads.map((file) => (
                      <li
                        key={file.filename}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div>
                          <p className="font-mono text-white">
                            {file.filename}
                          </p>
                          <p className="text-[11px] text-neutral-500">
                            {file.description}
                          </p>
                        </div>
                        <a
                          href={client.downloadUrl(file.url)}
                          download={file.filename}
                          className="shrink-0 border border-white/25 px-2.5 py-1 font-mono text-[11px] text-white transition-colors hover:border-white hover:bg-white hover:text-black"
                        >
                          Download
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Calibration note */}
              {metaTab === 'qc' && (
                <div className="border border-white/12 bg-black p-5">
                  <h2 className="border-b border-white/10 pb-3 text-sm font-medium text-white">
                    Calibration &amp; Provenance Note
                  </h2>
                  <p className="mt-3 text-xs leading-relaxed text-neutral-400">
                    This output is produced by a deterministic discrete-event
                    simulation on an invented site near 0°N, 0°E. It contains no
                    personal data, no real-world observations, and no measured
                    demand. Parameters (arrival rates, gate service rates, dwell
                    times, parking capacities, and parade band speeds) are
                    uncalibrated placeholders until observed gate scans, counts,
                    or telemetry are supplied.
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-neutral-400">
                    Before using this model for operational planning, calibrate
                    the scenario YAML against verified counts and follow the
                    governance checklist in{' '}
                    <a
                      href="https://github.com/islegrid/islegrid-platform/blob/main/docs/synthetic-mobility.md"
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-white underline decoration-white/40 underline-offset-4 hover:decoration-white"
                    >
                      docs/synthetic-mobility.md
                    </a>
                    .
                  </p>
                  <p className="mt-4 border-t border-white/10 pt-3 font-mono text-[11px] text-neutral-500">
                    Generated: {run.summary.generated_at} · Run ID: {run.run_id}
                  </p>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
