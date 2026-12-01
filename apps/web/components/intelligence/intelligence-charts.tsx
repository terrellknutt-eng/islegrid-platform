'use client';

import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts';
import type {
  EntertainmentIntelligenceResponse,
  IntelligenceViewId,
} from '@islegrid/sdk';
import { EChartCanvas } from '@/components/workbench/echarts-panel';

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';

const BASE_TOOLTIP = {
  backgroundColor: '#000000',
  borderColor: 'rgba(255,255,255,0.22)',
  borderWidth: 1,
  textStyle: { color: '#ffffff', fontFamily: MONO_FONT, fontSize: 11 },
};

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

interface IntelligenceChartsProps {
  data: EntertainmentIntelligenceResponse;
  activeView: IntelligenceViewId;
}

export function IntelligenceCharts({
  data,
  activeView,
}: IntelligenceChartsProps) {
  const densityOption = useMemo<EChartsCoreOption>(() => {
    const rows = data.tables.parishes.slice(0, 14);
    return {
      backgroundColor: 'transparent',
      tooltip: {
        ...BASE_TOOLTIP,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10, fontFamily: MONO_FONT },
      },
      grid: { top: 28, right: 18, bottom: 56, left: 42 },
      xAxis: {
        type: 'category',
        data: rows.map((r) => r.name),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#a3a3a3', fontSize: 10, rotate: 32 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      series: [
        {
          name: 'Venues / 100 km²',
          type: 'bar',
          barMaxWidth: 14,
          itemStyle: { color: '#ffffff' },
          data: rows.map((r) => r.venues_per_100km2),
        },
        {
          name: 'Venues / 10k pop',
          type: 'bar',
          barMaxWidth: 14,
          itemStyle: { color: '#38bdf8' },
          data: rows.map((r) => r.venues_per_10k_people),
        },
      ],
    };
  }, [data.tables.parishes]);

  const monthSeasonOption = useMemo<EChartsCoreOption>(() => {
    const months = data.charts.seasonality.by_month;
    return {
      backgroundColor: 'transparent',
      tooltip: { ...BASE_TOOLTIP, trigger: 'axis' },
      grid: { top: 20, right: 20, bottom: 28, left: 40 },
      xAxis: {
        type: 'category',
        data: months.map((m) => MONTH_LABELS[m.month - 1] ?? String(m.month)),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#a3a3a3', fontSize: 10, fontFamily: MONO_FONT },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      series: [
        {
          name: 'Verified listings',
          type: 'line',
          smooth: false,
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { color: '#38bdf8', width: 1.75 },
          itemStyle: { color: '#38bdf8' },
          areaStyle: { color: 'rgba(56,189,248,0.12)' },
          data: months.map((m) => m.event_listings),
        },
      ],
    };
  }, [data.charts.seasonality.by_month]);

  const weekdayOption = useMemo<EChartsCoreOption>(() => {
    const days = data.charts.seasonality.by_weekday;
    return {
      backgroundColor: 'transparent',
      tooltip: {
        ...BASE_TOOLTIP,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      grid: { top: 16, right: 16, bottom: 28, left: 40 },
      xAxis: {
        type: 'category',
        data: days.map((d) => d.weekday.slice(0, 3)),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#a3a3a3', fontSize: 10, fontFamily: MONO_FONT },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      series: [
        {
          name: 'Listings',
          type: 'bar',
          barMaxWidth: 20,
          itemStyle: { color: '#ffffff' },
          data: days.map((d) => d.event_listings),
        },
      ],
    };
  }, [data.charts.seasonality.by_weekday]);

  const hourOption = useMemo<EChartsCoreOption>(() => {
    const hours = data.charts.seasonality.by_hour;
    return {
      backgroundColor: 'transparent',
      tooltip: { ...BASE_TOOLTIP, trigger: 'axis' },
      grid: { top: 16, right: 16, bottom: 28, left: 38 },
      xAxis: {
        type: 'category',
        data: hours.map((h) => `${String(h.hour).padStart(2, '0')}h`),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: {
          color: '#737373',
          fontSize: 9,
          fontFamily: MONO_FONT,
          interval: 2,
        },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      series: [
        {
          name: 'Start hour listings',
          type: 'bar',
          itemStyle: { color: '#38bdf8' },
          data: hours.map((h) => h.event_listings),
        },
      ],
    };
  }, [data.charts.seasonality.by_hour]);

  const genreOption = useMemo<EChartsCoreOption>(() => {
    const items = data.charts.genres.top_genres;
    return {
      backgroundColor: 'transparent',
      tooltip: {
        ...BASE_TOOLTIP,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      grid: { top: 12, right: 20, bottom: 24, left: 90 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      yAxis: {
        type: 'category',
        data: items.map((i) => i.genre),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#d4d4d4', fontSize: 11 },
      },
      series: [
        {
          name: 'Listing tags',
          type: 'bar',
          barMaxWidth: 16,
          itemStyle: { color: '#ffffff' },
          data: items.map((i) => i.listings),
        },
      ],
    };
  }, [data.charts.genres.top_genres]);

  const priceOption = useMemo<EChartsCoreOption>(() => {
    const rows = data.charts.ticket_prices;
    return {
      backgroundColor: 'transparent',
      tooltip: {
        ...BASE_TOOLTIP,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10, fontFamily: MONO_FONT },
      },
      grid: { top: 28, right: 18, bottom: 56, left: 54 },
      xAxis: {
        type: 'category',
        data: rows.map((r) => `${r.parish} (${r.currency})`),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#a3a3a3', fontSize: 10, rotate: 30 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      series: [
        {
          name: 'Min listed',
          type: 'bar',
          barMaxWidth: 12,
          itemStyle: { color: 'rgba(255,255,255,0.3)' },
          data: rows.map((r) => r.min_price_min),
        },
        {
          name: 'Median min',
          type: 'bar',
          barMaxWidth: 12,
          itemStyle: { color: '#38bdf8' },
          data: rows.map((r) => r.median_price_min),
        },
        {
          name: 'Max listed',
          type: 'line',
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { color: '#f59e0b', width: 1.5 },
          itemStyle: { color: '#f59e0b' },
          data: rows.map((r) => r.max_price_max),
        },
      ],
    };
  }, [data.charts.ticket_prices]);

  const accessibilityOption = useMemo<EChartsCoreOption>(() => {
    const rows = data.charts.accessibility;
    return {
      backgroundColor: 'transparent',
      tooltip: {
        ...BASE_TOOLTIP,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#a3a3a3', fontSize: 10, fontFamily: MONO_FONT },
      },
      grid: { top: 28, right: 18, bottom: 56, left: 42 },
      xAxis: {
        type: 'category',
        data: rows.map((r) => r.parish),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#a3a3a3', fontSize: 10, rotate: 32 },
      },
      yAxis: {
        type: 'value',
        max: 100,
        axisLabel: {
          color: '#737373',
          fontSize: 10,
          fontFamily: MONO_FONT,
          formatter: '{value}%',
        },
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
      },
      series: [
        {
          name: 'Within 5 km',
          type: 'bar',
          barMaxWidth: 12,
          itemStyle: { color: '#ffffff' },
          data: rows.map((r) => r.share_within_5km),
        },
        {
          name: 'Within 10 km',
          type: 'bar',
          barMaxWidth: 12,
          itemStyle: { color: '#38bdf8' },
          data: rows.map((r) => r.share_within_10km),
        },
        {
          name: 'Within 20 km',
          type: 'line',
          symbol: 'circle',
          symbolSize: 4,
          lineStyle: { color: '#a3a3a3', width: 1.25 },
          itemStyle: { color: '#a3a3a3' },
          data: rows.map((r) => r.share_within_20km),
        },
      ],
    };
  }, [data.charts.accessibility]);

  const saturationOption = useMemo<EChartsCoreOption>(() => {
    const dist = data.charts.saturation.competition_distribution;
    return {
      backgroundColor: 'transparent',
      tooltip: {
        ...BASE_TOOLTIP,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      grid: { top: 18, right: 16, bottom: 28, left: 44 },
      xAxis: {
        type: 'category',
        data: dist.map((d) => `${d.competing_listings} nearby`),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.16)' } },
        axisLabel: { color: '#a3a3a3', fontSize: 10, fontFamily: MONO_FONT },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.07)' } },
        axisLabel: { color: '#737373', fontSize: 10, fontFamily: MONO_FONT },
      },
      series: [
        {
          name: 'Listings',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: { color: '#f59e0b' },
          data: dist.map((d) => d.events),
        },
      ],
    };
  }, [data.charts.saturation.competition_distribution]);

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {(activeView === 'density' || activeView === 'events') && (
        <>
          <ChartCard
            title="Parish venue density"
            subtitle="Per 100 km² and per 10k WorldPop 2020 estimated people"
            dataKind={data.data_kind}
          >
            <EChartCanvas
              option={densityOption}
              label="Parish venue density chart"
              height={260}
            />
          </ChartCard>
          <ChartCard
            title="Monthly event listings"
            subtitle="Verified listing counts only (never attendance)"
            dataKind={data.data_kind}
          >
            <EChartCanvas
              option={monthSeasonOption}
              label="Monthly verified listings chart"
              height={260}
            />
          </ChartCard>
        </>
      )}

      {activeView === 'seasonality' && (
        <>
          <ChartCard
            title="Monthly listing trajectory"
            subtitle={`Dry: ${data.charts.seasonality.by_season[0]?.event_listings ?? 0} · Rainy: ${data.charts.seasonality.by_season[1]?.event_listings ?? 0}`}
            dataKind={data.data_kind}
          >
            <EChartCanvas
              option={monthSeasonOption}
              label="Monthly seasonality chart"
              height={250}
            />
          </ChartCard>
          <ChartCard
            title="Listings by weekday"
            subtitle="America/Jamaica local time"
            dataKind={data.data_kind}
          >
            <EChartCanvas
              option={weekdayOption}
              label="Weekday seasonality chart"
              height={250}
            />
          </ChartCard>
          <div className="xl:col-span-2">
            <ChartCard
              title="Listings by local start hour"
              subtitle="24-hour distribution in America/Jamaica"
              dataKind={data.data_kind}
            >
              <EChartCanvas
                option={hourOption}
                label="Hourly start time chart"
                height={220}
              />
            </ChartCard>
          </div>
        </>
      )}

      {activeView === 'genre' && (
        <>
          <ChartCard
            title="Top listed genres"
            subtitle="Count of genre tags across filtered verified listings"
            dataKind={data.data_kind}
          >
            <EChartCanvas
              option={genreOption}
              label="Top genres horizontal bar chart"
              height={260}
            />
          </ChartCard>
          <ChartCard
            title="Backend genre-profile clusters (k=4)"
            subtitle="K-means clusters computed on normalized venue genre shares"
            dataKind={data.data_kind}
          >
            <ul className="divide-y divide-white/10">
              {data.charts.genres.clusters.map((c) => (
                <li
                  key={c.genre_cluster}
                  className="flex items-start justify-between gap-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-mono text-white">
                      Cluster {c.genre_cluster}
                    </p>
                    <p className="mt-1 text-neutral-400">{c.top_genres}</p>
                  </div>
                  <span className="shrink-0 font-mono text-sky-300">
                    {c.venues} venues
                  </span>
                </li>
              ))}
            </ul>
          </ChartCard>
        </>
      )}

      {activeView === 'price' && (
        <div className="xl:col-span-2">
          <ChartCard
            title="Ticket price geography by parish & currency"
            subtitle="Listed currency units only; no currency conversion applied"
            dataKind={data.data_kind}
          >
            {data.charts.ticket_prices.length === 0 ? (
              <p className="py-12 text-center text-xs text-neutral-500">
                No priced listings available for the selected parish.
              </p>
            ) : (
              <EChartCanvas
                option={priceOption}
                label="Ticket price geography chart"
                height={280}
              />
            )}
          </ChartCard>
        </div>
      )}

      {activeView === 'accessibility' && (
        <div className="xl:col-span-2">
          <ChartCard
            title="Population-weighted accessibility by parish"
            subtitle="Share of WorldPop 2020 estimated population within 5, 10 and 20 km (straight-line EPSG:3448)"
            dataKind={data.data_kind}
          >
            <EChartCanvas
              option={accessibilityOption}
              label="Parish accessibility chart"
              height={280}
            />
          </ChartCard>
        </div>
      )}

      {activeView === 'saturation' && (
        <>
          <ChartCard
            title="Overlapping listing competition"
            subtitle="Nearby listings within 2 km and ±3 h window"
            dataKind={data.data_kind}
          >
            <EChartCanvas
              option={saturationOption}
              label="Overlapping competition distribution chart"
              height={250}
            />
          </ChartCard>
          <ChartCard
            title="Peak daily H3 listing saturation"
            subtitle="Highest single-day listing counts per H3 resolution-8 cell"
            dataKind={data.data_kind}
          >
            <div className="max-h-[250px] overflow-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead className="sticky top-0 bg-black text-[10px] uppercase text-neutral-500">
                  <tr className="border-b border-white/15">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Parish</th>
                    <th className="py-2 pr-3">H3 Cell</th>
                    <th className="py-2 text-right">Listings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8 text-neutral-300">
                  {data.charts.saturation.top_days_h3
                    .slice(0, 12)
                    .map((row) => (
                      <tr key={`${row.local_date}-${row.h3_cell}`}>
                        <td className="py-2 pr-3">{row.local_date}</td>
                        <td className="py-2 pr-3 font-sans text-xs">
                          {row.parish}
                        </td>
                        <td className="py-2 pr-3 text-neutral-500">
                          {row.h3_cell}
                        </td>
                        <td className="py-2 text-right text-amber-400">
                          {row.event_listings}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  dataKind,
  children,
}: {
  title: string;
  subtitle: string;
  dataKind: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border border-white/15 bg-black p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="eyebrow text-neutral-300">{title}</p>
          <p className="mt-1 text-xs text-neutral-500">{subtitle}</p>
        </div>
        <span className="border border-white/20 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-neutral-400">
          {dataKind}
        </span>
      </div>
      {children}
    </section>
  );
}
