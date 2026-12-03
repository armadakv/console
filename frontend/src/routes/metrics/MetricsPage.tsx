import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { clsx } from 'clsx';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import MetricChart from './components/MetricChart';
import { buildCharts, type MetricsTab, RANGE_SPEC, RANGES, TABS, type TimeRange } from './queries';
import type { MetricsSearch } from './search';

import { useNavigation } from '@/context/NavigationContext';
import { useClusterInfo } from '@/hooks/useApi';
import { useBreadcrumbs } from '@/hooks/useBreadcrumbs';
import { SegmentedControl, Select } from '@/shared';
import { RefreshButton } from '@/shared/RefreshButton';

const TAB_LABELS: Record<MetricsTab, string> = {
  traffic: 'Traffic',
  storage: 'Storage',
  cluster: 'Cluster',
};

const REFRESH_MS = 30_000;

// Window ending now, aligned to the step so refetches share cache keys.
const useWindow = (range: TimeRange) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  const { seconds, step, window } = RANGE_SPEC[range];
  const end = Math.floor(now / 1000 / step) * step;
  const reset = useCallback(() => setNow(Date.now()), []);
  return { start: String(end - seconds), end: String(end), step: String(step), window, reset };
};

interface MetricsViewProps {
  search: MetricsSearch;
  onSearchChange: (search: MetricsSearch) => void;
}

export const MetricsView: React.FC<MetricsViewProps> = ({ search, onSearchChange }) => {
  useBreadcrumbs([{ label: 'Metrics', current: true }]);
  const tab = search.tab ?? 'traffic';
  const range = search.range ?? '1h';
  const node = search.node;
  const { data: cluster } = useClusterInfo();
  const { start, end, step, window, reset } = useWindow(range);
  const queryClient = useQueryClient();
  const fetching = useIsFetching({ queryKey: ['metrics-range'] }) > 0;
  const { setPageAction, resetPageAction } = useNavigation();

  const refresh = useCallback(() => {
    reset();
    queryClient.invalidateQueries({ queryKey: ['metrics-range'] });
  }, [reset, queryClient]);

  useEffect(() => {
    setPageAction(<RefreshButton onClick={refresh} isRefreshing={fetching} variant="header" />);
    return () => resetPageAction();
  }, [setPageAction, resetPageAction, refresh, fetching]);

  const charts = useMemo(() => buildCharts(tab, { node, window }), [tab, node, window]);
  const nodeOptions = useMemo(
    () => [
      { value: '', label: 'All nodes' },
      ...(cluster?.members ?? []).map((m) => ({ value: m.id, label: m.name || m.id })),
    ],
    [cluster],
  );

  const update = (patch: Partial<MetricsSearch>) => {
    const next = { ...search, ...patch };
    onSearchChange({
      tab: next.tab === 'traffic' ? undefined : next.tab,
      node: next.node || undefined,
      range: next.range === '1h' ? undefined : next.range,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="tablist"
          aria-label="Metric group"
          className="flex rounded-lg border border-slate-700 overflow-hidden"
        >
          {TABS.map((t, i) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => update({ tab: t })}
              className={clsx(
                'px-3 py-1 text-xs font-medium transition-colors',
                i > 0 && 'border-l border-slate-700',
                tab === t
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-700/60',
              )}
            >
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label htmlFor="metrics-node" className="text-xs text-slate-500">
            Node
          </label>
          <Select
            id="metrics-node"
            size="xs"
            value={node ?? ''}
            options={nodeOptions}
            onChange={(v) => update({ node: v })}
            className="w-44"
          />
          <span className="text-xs text-slate-500 ml-2" aria-hidden>
            Range
          </span>
          <SegmentedControl
            label="Time range"
            size="xs"
            options={RANGES}
            value={range}
            onChange={(r) => update({ range: r })}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4" role="tabpanel">
        {charts.map((c) => (
          <MetricChart key={c.id} chart={c} start={start} end={end} step={step} />
        ))}
      </div>
    </div>
  );
};

const MetricsPage: React.FC = () => {
  const search = useSearch({ from: '/metrics' });
  const navigate = useNavigate({ from: '/metrics' });
  const onSearchChange = useCallback(
    (next: MetricsSearch) => navigate({ search: next, replace: true }),
    [navigate],
  );
  return <MetricsView search={search} onSearchChange={onSearchChange} />;
};

export default MetricsPage;
