import { Loader2 } from 'lucide-react';
import React, { useMemo } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { formatAxis, formatValue } from '../format';
import type { ChartDef } from '../queries';

import { useMetricsRangeQuery } from '@/hooks/useApi';
import { Panel, PanelHeader } from '@/shared';
import type { MetricsQueryResponse } from '@/types';

const COLORS = [
  '#3b82f6',
  '#22c55e',
  '#f97316',
  '#a855f7',
  '#06b6d4',
  '#eab308',
  '#ec4899',
  '#94a3b8',
];

export interface Series {
  name: string;
  points: [number, number][];
}

export const toSeries = (data: MetricsQueryResponse | undefined, by: string[]): Series[] => {
  if (data?.data?.resultType !== 'matrix') return [];
  return data.data.result
    .map((r) => ({
      name:
        by
          .map((l) => r.metric[l] ?? '')
          .filter(Boolean)
          .join(' · ') || 'value',
      points: r.values.map(([t, v]) => [t * 1000, parseFloat(v)] as [number, number]),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

// Rows keyed by timestamp with one column per series, as recharts expects.
export const toRows = (series: Series[]) => {
  const rows = new Map<number, Record<string, number | null>>();
  series.forEach((s, i) => {
    for (const [t, v] of s.points) {
      const row = rows.get(t) ?? { t };
      row[`s${i}`] = Number.isFinite(v) ? v : null;
      rows.set(t, row);
    }
  });
  return [...rows.values()].sort((a, b) => (a.t as number) - (b.t as number));
};

const lastFinite = (s: Series) => {
  for (let i = s.points.length - 1; i >= 0; i--) {
    if (Number.isFinite(s.points[i][1])) return s.points[i][1];
  }
  return null;
};

const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

interface MetricChartProps {
  chart: ChartDef;
  start: string;
  end: string;
  step: string;
}

const MetricChart: React.FC<MetricChartProps> = ({ chart, start, end, step }) => {
  const { data, isLoading, isError } = useMetricsRangeQuery(chart.query, start, end, step, {
    keepPrevious: true,
  });
  const series = useMemo(() => {
    const all = toSeries(data, chart.by);
    return chart.hideZero ? all.filter((s) => s.points.some(([, v]) => v !== 0)) : all;
  }, [data, chart.by, chart.hideZero]);
  const rows = useMemo(() => toRows(series), [series]);
  const empty = series.every((s) => lastFinite(s) === null);

  return (
    <Panel>
      <PanelHeader title={chart.title} />
      <div className="p-3 space-y-2" data-testid={`chart-${chart.id}`}>
        <div className="h-44">
          {isLoading ? (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
            </div>
          ) : isError ? (
            <div className="flex items-center justify-center h-full text-xs text-red-400">
              Query failed
            </div>
          ) : series.length === 0 || empty ? (
            <div className="flex items-center justify-center h-full text-xs text-slate-500">
              {chart.hideZero && toSeries(data, chart.by).length > 0
                ? 'None in this range'
                : 'No data'}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={formatTime}
                  tick={{ fill: '#64748b', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={40}
                />
                <YAxis
                  domain={[0, 'auto']}
                  tick={{ fill: '#64748b', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={(v: number) => formatAxis(chart.unit, v)}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '6px',
                    fontSize: '11px',
                    color: '#e2e8f0',
                  }}
                  labelFormatter={(ms) => formatTime(Number(ms))}
                  formatter={(v, key) => [
                    formatValue(chart.unit, v === null ? null : Number(v)),
                    series[Number(String(key).slice(1))]?.name ?? String(key),
                  ]}
                />
                {series.map((s, i) => (
                  <Line
                    key={s.name}
                    dataKey={`s${i}`}
                    name={s.name}
                    stroke={COLORS[i % COLORS.length]}
                    strokeWidth={1.5}
                    dot={false}
                    isAnimationActive={false}
                    type="monotone"
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
        {series.length > 0 && !empty && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
            {series.map((s, i) => (
              <li key={s.name} className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: COLORS[i % COLORS.length] }}
                />
                <span className="text-slate-400 truncate">{s.name}</span>
                <span className="font-mono text-slate-200">
                  {formatValue(chart.unit, lastFinite(s))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
};

export default MetricChart;
