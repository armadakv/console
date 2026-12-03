import { type MetricsTab, RANGES, TABS, type TimeRange } from './queries';

export interface MetricsSearch {
  tab?: MetricsTab;
  node?: string;
  range?: TimeRange;
}

const oneOf = <T extends string>(v: unknown, opts: readonly T[]) =>
  opts.includes(v as T) ? (v as T) : undefined;

export const validateMetricsSearch = (raw: Record<string, unknown>): MetricsSearch => {
  const s: MetricsSearch = {
    tab: oneOf(raw.tab, TABS),
    node:
      raw.node === undefined || raw.node === null || raw.node === '' ? undefined : String(raw.node),
    range: oneOf(raw.range, RANGES),
  };
  return Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as MetricsSearch;
};
