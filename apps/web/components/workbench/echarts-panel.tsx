'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { ECharts, EChartsCoreOption } from 'echarts';
import type {
  CategoryBreakdownPoint,
  TimeSeriesPoint,
} from '@/lib/workbench/datasets';

interface EChartCanvasProps {
  option: EChartsCoreOption;
  label: string;
  height?: number;
}

export function EChartCanvas({
  option,
  label,
  height = 240,
}: EChartCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ECharts | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;

    async function mount() {
      const echarts = await import('echarts');
      if (disposed || !el) return;
      const instance = echarts.init(el, undefined, { renderer: 'svg' });
      chartRef.current = instance;
      instance.setOption(option);

      observer = new ResizeObserver(() => {
        instance.resize();
      });
      observer.observe(el);
    }

    void mount();

    return () => {
      disposed = true;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
    // Mount once; updates are applied in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: true });
  }, [option]);

  return (
    <div
      ref={hostRef}
      role="img"
      aria-label={label}
      style={{ height }}
      className="w-full"
    />
  );
}

export function TimeSeriesChart({
  data,
  metricLabel,
  isFixture,
}: {
  data: readonly TimeSeriesPoint[];
  metricLabel: string;
  isFixture: boolean;
}) {
  const option = useMemo<EChartsCoreOption>(
    () => ({
      backgroundColor: 'transparent',
      animationDuration: 350,
      grid: { top: 28, right: 44, bottom: 28, left: 40 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#000000',
        borderColor: 'rgba(255,255,255,0.22)',
        borderWidth: 1,
        textStyle: {
          color: '#ffffff',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 11,
        },
      },
      xAxis: {
        type: 'category',
        data: data.map((d) => d.period),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisTick: { show: false },
        axisLabel: {
          color: '#737373',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 10,
        },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Count',
          nameTextStyle: { color: '#737373', fontSize: 10 },
          splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
          axisLabel: {
            color: '#737373',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 10,
          },
        },
        {
          type: 'value',
          name: 'Mean',
          nameTextStyle: { color: '#38bdf8', fontSize: 10 },
          splitLine: { show: false },
          axisLabel: {
            color: '#38bdf8',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 10,
          },
        },
      ],
      series: [
        {
          name: 'Records',
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color: 'rgba(255,255,255,0.22)' },
          data: data.map((d) => d.count),
        },
        {
          name: `Mean ${metricLabel}`,
          type: 'line',
          yAxisIndex: 1,
          smooth: false,
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { color: '#38bdf8', width: 1.5 },
          itemStyle: { color: '#38bdf8' },
          data: data.map((d) => d.meanValue),
        },
      ],
    }),
    [data, metricLabel],
  );

  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center border border-white/10 text-xs text-neutral-500">
        No records match the current filters.
      </div>
    );
  }

  return (
    <EChartCanvas
      option={option}
      label={`Time series chart of ${metricLabel}${isFixture ? ' (synthetic fixture)' : ''}`}
      height={240}
    />
  );
}

export function CategoryBreakdownChart({
  data,
  isFixture,
}: {
  data: readonly CategoryBreakdownPoint[];
  isFixture: boolean;
}) {
  const option = useMemo<EChartsCoreOption>(
    () => ({
      backgroundColor: 'transparent',
      animationDuration: 350,
      grid: { top: 12, right: 24, bottom: 24, left: 96 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#000000',
        borderColor: 'rgba(255,255,255,0.22)',
        borderWidth: 1,
        textStyle: {
          color: '#ffffff',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 11,
        },
      },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: {
          color: '#737373',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 10,
        },
      },
      yAxis: {
        type: 'category',
        data: data.map((d) => d.label),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisTick: { show: false },
        axisLabel: { color: '#d4d4d4', fontSize: 11 },
      },
      series: [
        {
          name: 'Features',
          type: 'bar',
          barMaxWidth: 16,
          itemStyle: { color: '#ffffff' },
          data: data.map((d) => d.count),
        },
      ],
    }),
    [data],
  );

  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center border border-white/10 text-xs text-neutral-500">
        No category distribution for the current selection.
      </div>
    );
  }

  return (
    <EChartCanvas
      option={option}
      label={`Category distribution chart${isFixture ? ' (synthetic fixture)' : ''}`}
      height={240}
    />
  );
}
