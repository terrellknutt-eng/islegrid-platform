'use client';

import { useMemo, useState } from 'react';
import type { EChartsCoreOption } from 'echarts';
import type { SimulationRunResponse } from '@islegrid/sdk';
import { SubTabs } from '@/components/ui/sub-tabs';
import { EChartCanvas } from '@/components/workbench/echarts-panel';
import { SyntheticBanner } from './synthetic-banner';

type ChartGroup = 'arrivals-gates' | 'parking-parade' | 'all';

interface SimulationChartsProps {
  run: SimulationRunResponse;
  selectedBin: number;
}

const CHART_PALETTE = ['#ffffff', '#38bdf8', '#f59e0b', '#a3a3a3', '#34d399'];

function formatBinLabel(iso: string): string {
  const match = /T(\d{2}:\d{2})/.exec(iso);
  return match?.[1] ?? iso;
}

function baseTooltip() {
  return {
    trigger: 'axis' as const,
    backgroundColor: '#000000',
    borderColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    textStyle: {
      color: '#ffffff',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 11,
    },
  };
}

function activeBinMarkLine(label: string) {
  return {
    silent: true,
    symbol: ['none', 'none'],
    lineStyle: {
      color: '#f59e0b',
      width: 1.5,
      type: 'dashed' as const,
    },
    label: { show: false },
    data: [{ xAxis: label }],
  };
}

function axisDefaults(labels: string[]) {
  return {
    type: 'category' as const,
    data: labels,
    axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
    axisTick: { show: false },
    axisLabel: {
      color: '#737373',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 10,
    },
  };
}

function yAxisDefaults(name: string) {
  return {
    type: 'value' as const,
    name,
    nameTextStyle: {
      color: '#737373',
      fontSize: 10,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    },
    splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
    axisLabel: {
      color: '#737373',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 10,
    },
  };
}

export function SimulationCharts({ run, selectedBin }: SimulationChartsProps) {
  const [group, setGroup] = useState<ChartGroup>('all');
  const series = run.timeseries.series;
  const binLabels = useMemo(
    () => series.map((s) => formatBinLabel(s.bin_start)),
    [series],
  );
  const currentLabel = binLabels[selectedBin] ?? '';

  const gateIds = useMemo(
    () =>
      (run.summary.parameters.gates ?? []).map((g) => g.id).length > 0
        ? (run.summary.parameters.gates ?? []).map((g) => g.id)
        : ['gate-a', 'gate-b'],
    [run.summary.parameters.gates],
  );

  const parkingLots = useMemo(
    () => run.summary.parameters.parking ?? [],
    [run.summary.parameters.parking],
  );

  // 1. Simulated arrivals (total and by car, plus refused parking)
  const arrivalsOption = useMemo<EChartsCoreOption>(
    () => ({
      backgroundColor: 'transparent',
      animationDuration: 250,
      grid: { top: 34, right: 16, bottom: 26, left: 46 },
      tooltip: baseTooltip(),
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10 },
      },
      xAxis: axisDefaults(binLabels),
      yAxis: yAxisDefaults('Sim. count'),
      series: [
        {
          name: 'Simulated arrivals (total)',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color: '#ffffff', width: 2 },
          itemStyle: { color: '#ffffff' },
          areaStyle: { color: 'rgba(255,255,255,0.07)' },
          data: series.map((s) => s.arrivals),
          markLine: activeBinMarkLine(currentLabel),
        },
        {
          name: 'Simulated arrivals (by car)',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color: '#38bdf8', width: 1.75 },
          itemStyle: { color: '#38bdf8' },
          data: series.map((s) => s.arrivals_by_car),
        },
        {
          name: 'Refused parking (sim.)',
          type: 'bar',
          barMaxWidth: 8,
          itemStyle: { color: 'rgba(245,158,11,0.55)' },
          data: series.map((s) => s.refused_parking),
        },
      ],
    }),
    [binLabels, currentLabel, series],
  );

  // 2. Simulated entries & exits per gate
  const gateFlowOption = useMemo<EChartsCoreOption>(() => {
    const chartSeries = gateIds.flatMap((gateId, idx) => {
      const color = CHART_PALETTE[idx % CHART_PALETTE.length];
      return [
        {
          name: `${gateId} entries`,
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color, width: 2 },
          itemStyle: { color },
          data: series.map((s) => Number(s[`${gateId}_entries`] ?? 0)),
          ...(idx === 0 ? { markLine: activeBinMarkLine(currentLabel) } : {}),
        },
        {
          name: `${gateId} exits`,
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color, width: 1.5, type: 'dashed' as const },
          itemStyle: { color },
          data: series.map((s) => Number(s[`${gateId}_exits`] ?? 0)),
        },
      ];
    });

    return {
      backgroundColor: 'transparent',
      animationDuration: 250,
      grid: { top: 34, right: 16, bottom: 26, left: 46 },
      tooltip: baseTooltip(),
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10 },
      },
      xAxis: axisDefaults(binLabels),
      yAxis: yAxisDefaults('Sim. count'),
      series: chartSeries,
    };
  }, [binLabels, currentLabel, gateIds, series]);

  // 3. Simulated max queue & mean wait per gate
  const gateQueueOption = useMemo<EChartsCoreOption>(() => {
    const chartSeries = gateIds.flatMap((gateId, idx) => {
      const color = CHART_PALETTE[idx % CHART_PALETTE.length];
      return [
        {
          name: `${gateId} max queue`,
          type: 'bar',
          yAxisIndex: 0,
          barMaxWidth: 10,
          itemStyle: { color, opacity: 0.8 },
          data: series.map((s) => Number(s[`${gateId}_queue_max`] ?? 0)),
          ...(idx === 0 ? { markLine: activeBinMarkLine(currentLabel) } : {}),
        },
        {
          name: `${gateId} mean wait (min)`,
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          lineStyle: { color, width: 1.75, type: 'dotted' as const },
          itemStyle: { color },
          data: series.map((s) =>
            Number(Number(s[`${gateId}_mean_wait_min`] ?? 0).toFixed(2)),
          ),
        },
      ];
    });

    return {
      backgroundColor: 'transparent',
      animationDuration: 250,
      grid: { top: 34, right: 44, bottom: 26, left: 46 },
      tooltip: baseTooltip(),
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10 },
      },
      xAxis: axisDefaults(binLabels),
      yAxis: [
        yAxisDefaults('Max queue'),
        {
          ...yAxisDefaults('Wait (min)'),
          splitLine: { show: false },
        },
      ],
      series: chartSeries,
    };
  }, [binLabels, currentLabel, gateIds, series]);

  // 4. Simulated parking occupancy against capacity
  const parkingOption = useMemo<EChartsCoreOption>(() => {
    const chartSeries = parkingLots.map((lot, idx) => {
      const color = CHART_PALETTE[idx % CHART_PALETTE.length];
      return {
        name: `${lot.id} occupied (cap ${lot.capacity_cars})`,
        type: 'line',
        smooth: true,
        showSymbol: false,
        lineStyle: { color, width: 2 },
        itemStyle: { color },
        data: series.map((s) => Number(s[`${lot.id}_occupied_cars_max`] ?? 0)),
        markLine: {
          silent: true,
          symbol: ['none', 'none'],
          data: [
            ...(idx === 0
              ? [
                  {
                    xAxis: currentLabel,
                    lineStyle: { color: '#f59e0b', width: 1.5, type: 'dashed' },
                    label: { show: false },
                  },
                ]
              : []),
            {
              yAxis: lot.capacity_cars,
              lineStyle: { color, width: 1, type: 'dotted', opacity: 0.7 },
              label: {
                formatter: `${lot.id} cap (${lot.capacity_cars})`,
                color: '#a3a3a3',
                fontSize: 9,
                position: 'insideEndTop',
              },
            },
          ],
        },
      };
    });

    return {
      backgroundColor: 'transparent',
      animationDuration: 250,
      grid: { top: 34, right: 16, bottom: 26, left: 46 },
      tooltip: baseTooltip(),
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10 },
      },
      xAxis: axisDefaults(binLabels),
      yAxis: yAxisDefaults('Sim. cars'),
      series: chartSeries,
    };
  }, [binLabels, currentLabel, parkingLots, series]);

  // 5. Simulated band progress % over bins
  const bandProgressOption = useMemo<EChartsCoreOption>(() => {
    const rawFeatures = Array.isArray(run.layers.route_progression?.features)
      ? (run.layers.route_progression.features as {
          properties?: Record<string, unknown>;
        }[])
      : [];

    const byBand = new Map<string, Map<number, number>>();
    for (const f of rawFeatures) {
      const band = String(f.properties?.band ?? '');
      const bin = Number(f.properties?.bin ?? -1);
      const pct = Number(f.properties?.progress_pct ?? 0);
      if (!band || bin < 0) continue;
      if (!byBand.has(band)) byBand.set(band, new Map());
      byBand.get(band)?.set(bin, pct);
    }

    const bands = Array.from(byBand.keys()).sort();
    const chartSeries = bands.map((band, idx) => {
      const color =
        idx === 0 ? '#f59e0b' : CHART_PALETTE[idx % CHART_PALETTE.length];
      const map = byBand.get(band)!;
      return {
        name: `${band} progress (%)`,
        type: 'line',
        smooth: false,
        showSymbol: false,
        lineStyle: { color, width: 2 },
        itemStyle: { color },
        data: series.map((s) => Number((map.get(s.bin) ?? 0).toFixed(1))),
        ...(idx === 0 ? { markLine: activeBinMarkLine(currentLabel) } : {}),
      };
    });

    return {
      backgroundColor: 'transparent',
      animationDuration: 250,
      grid: { top: 34, right: 16, bottom: 26, left: 46 },
      tooltip: baseTooltip(),
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10 },
      },
      xAxis: axisDefaults(binLabels),
      yAxis: {
        ...yAxisDefaults('Progress %'),
        min: 0,
        max: 100,
      },
      series: chartSeries,
    };
  }, [binLabels, currentLabel, run.layers.route_progression, series]);

  const cards = [
    {
      group: 'arrivals-gates' as const,
      title: 'Simulated Arrivals (Total & by Car)',
      subtitle:
        'Per-bin simulated arrivals, car arrivals, and refused-parking counts',
      option: arrivalsOption,
      label: 'Simulated arrivals total and by car chart',
    },
    {
      group: 'arrivals-gates' as const,
      title: 'Simulated Entries & Exits per Gate',
      subtitle:
        'Solid lines: simulated entries · Dashed lines: simulated exits',
      option: gateFlowOption,
      label: 'Simulated entries and exits per gate chart',
    },
    {
      group: 'arrivals-gates' as const,
      title: 'Simulated Max Queue & Mean Wait per Gate',
      subtitle: 'Bars: simulated max queue · Dotted lines: mean wait (minutes)',
      option: gateQueueOption,
      label: 'Simulated max queue and mean wait per gate chart',
    },
    {
      group: 'parking-parade' as const,
      title: 'Simulated Parking Occupancy vs. Capacity',
      subtitle:
        'Peak simulated occupied cars per lot against configured capacity',
      option: parkingOption,
      label: 'Simulated parking occupancy against capacity chart',
    },
    {
      group: 'parking-parade' as const,
      title: 'Simulated Parade Band Progress (%)',
      subtitle: 'Percentage of invented corridor traversed per band over time',
      option: bandProgressOption,
      label: 'Simulated parade band progress percentage chart',
      fullWidth: true,
    },
  ];

  const visibleCards =
    group === 'all' ? cards : cards.filter((c) => c.group === group);

  return (
    <section aria-label="Simulation analytical charts" className="space-y-5">
      <SubTabs
        label="Simulation chart groups"
        value={group}
        onChange={setGroup}
        options={[
          { id: 'all', label: 'All charts', count: cards.length },
          { id: 'arrivals-gates', label: 'Arrivals & Gates', count: 3 },
          { id: 'parking-parade', label: 'Parking & Parade', count: 2 },
        ]}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        {visibleCards.map((card) => (
          <article
            key={card.title}
            className={`border border-white/12 bg-black ${
              card.fullWidth ? 'lg:col-span-2' : ''
            }`}
          >
            <SyntheticBanner variant="card" />
            <div className="p-4 sm:p-5">
              <h3 className="text-sm font-medium tracking-[-0.01em] text-white">
                {card.title}
              </h3>
              <p className="mt-1 text-xs text-neutral-500">{card.subtitle}</p>
              <div className="mt-4">
                <EChartCanvas
                  option={card.option}
                  label={card.label}
                  height={card.fullWidth ? 220 : 240}
                />
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
