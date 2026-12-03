import { Link } from '@tanstack/react-router';
import React from 'react';

import { formatValue } from '../../metrics/format';
import { HEADLINE, READ_METHODS, type Unit, WRITE_METHODS } from '../../metrics/queries';

import { useMetricsQuery } from '@/hooks/useApi';
import type { MetricsQueryResponse } from '@/types';

const instantValue = (data?: MetricsQueryResponse): number | null => {
  if (data?.data?.resultType !== 'vector' || data.data.result.length === 0) return null;
  const v = parseFloat(data.data.result[0].value[1]);
  return Number.isFinite(v) ? v : null;
};

const Tile: React.FC<{ label: string; query: string; unit: Unit; hint?: string }> = ({
  label,
  query,
  unit,
  hint = 'Open traffic metrics',
}) => {
  const { data, isLoading } = useMetricsQuery(query);
  return (
    <Link
      to="/metrics"
      search={{}}
      className="flex items-baseline gap-2 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:border-slate-700 hover:bg-slate-800/60 transition-colors"
      title={hint}
    >
      <span className="text-xs text-slate-500">{label}</span>
      <span className="text-sm font-semibold font-mono text-slate-100">
        {isLoading ? '…' : formatValue(unit, instantValue(data))}
      </span>
    </Link>
  );
};

const HeadlineTiles: React.FC = () => (
  <div className="flex flex-wrap items-center gap-2" aria-label="Traffic (last 5m)">
    <Tile label="KV req/s" query={HEADLINE.reqps} unit="reqps" />
    <Tile label="Errors" query={HEADLINE.errorPct} unit="percent" />
    <Tile
      label="Read p99"
      query={HEADLINE.readP99ms}
      unit="ms"
      hint={`p99 latency of ${READ_METHODS.join(', ')}`}
    />
    <Tile
      label="Write p99"
      query={HEADLINE.writeP99ms}
      unit="ms"
      hint={`p99 latency of ${WRITE_METHODS.join(', ')}`}
    />
  </div>
);

export default HeadlineTiles;
