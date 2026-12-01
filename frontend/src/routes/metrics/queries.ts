export type MetricsTab = 'traffic' | 'storage' | 'cluster';
export type TimeRange = '15m' | '1h' | '6h' | '24h';
export type Unit = 'reqps' | 'ops' | 'ms' | 'percent' | 'bytes' | 'Bps' | 'count' | 'perMin';

export const TABS: readonly MetricsTab[] = ['traffic', 'storage', 'cluster'];
export const RANGES: readonly TimeRange[] = ['15m', '1h', '6h', '24h'];

// Scrapes are 30s apart, so rate windows stay at 2m or more.
export const RANGE_SPEC: Record<TimeRange, { seconds: number; step: number; window: string }> = {
  '15m': { seconds: 15 * 60, step: 30, window: '2m' },
  '1h': { seconds: 60 * 60, step: 30, window: '2m' },
  '6h': { seconds: 6 * 60 * 60, step: 120, window: '5m' },
  '24h': { seconds: 24 * 60 * 60, step: 300, window: '15m' },
};

export interface ChartDef {
  id: string;
  title: string;
  unit: Unit;
  query: string;
  // Labels whose values name a series.
  by: string[];
  hideZero?: boolean;
}

export const KV = 'grpc_service="regatta.v1.KV"';
// The console's own polling and tooling, not client traffic.
export const NOISE = 'grpc_service!~"regatta.v1.Metrics|regatta.v1.Cluster|grpc.reflection.*"';

const quote = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

// Samples scraped before the node was identified carry no node_id; skip them.
export const selector = (matchers: string[], node?: string) =>
  `{${[...matchers, node ? `node_id=${quote(node)}` : 'node_id!=""'].join(', ')}}`;

interface BuildOptions {
  node?: string;
  window: string;
}

const trafficCharts = ({ node, window: w }: BuildOptions): ChartDef[] => {
  const handled = (m: string[]) => `grpc_server_handled_total${selector(m, node)}`;
  const buckets = `grpc_server_handling_seconds_bucket${selector([KV, 'grpc_type="unary"'], node)}`;
  const latency = (q: number, by: string) =>
    `histogram_quantile(${q}, sum by (le, ${by}) (rate(${buckets}[${w}]))) * 1000`;
  return [
    {
      id: 'req-method',
      title: 'KV requests by method',
      unit: 'reqps',
      by: ['grpc_method'],
      query: `sum by (grpc_method) (rate(${handled([KV])}[${w}]))`,
    },
    {
      id: 'req-node',
      title: 'KV requests by node',
      unit: 'reqps',
      by: ['node_name'],
      query: `sum by (node_name) (rate(${handled([KV])}[${w}]))`,
    },
    {
      id: 'errors',
      title: 'Errors by code',
      unit: 'reqps',
      by: ['grpc_code'],
      hideZero: true,
      query: `sum by (grpc_code) (rate(${handled(['grpc_code!="OK"', NOISE])}[${w}]))`,
    },
    {
      id: 'p99-method',
      title: 'p99 latency by method (unary KV)',
      unit: 'ms',
      by: ['grpc_method'],
      query: latency(0.99, 'grpc_method'),
    },
    {
      id: 'p50-method',
      title: 'p50 latency by method (unary KV)',
      unit: 'ms',
      by: ['grpc_method'],
      query: latency(0.5, 'grpc_method'),
    },
    {
      id: 'p99-node',
      title: 'p99 latency by node (unary KV)',
      unit: 'ms',
      by: ['node_name'],
      query: latency(0.99, 'node_name'),
    },
  ];
};

const storageCharts = ({ node, window: w }: BuildOptions): ChartDef[] => {
  // One node: a series per table; all nodes: per table and node.
  const by = node ? ['table'] : ['table', 'node_name'];
  const g = by.join(', ');
  const m = (name: string, extra: string[] = []) =>
    `regatta_table_storage_${name}${selector(extra, node)}`;
  const ratio = (hits: string, misses: string) => {
    const h = `sum by (${g}) (rate(${m(hits)}[${w}]))`;
    const mi = `sum by (${g}) (rate(${m(misses)}[${w}]))`;
    return `100 * ${h} / clamp_min(${h} + ${mi}, 1e-9)`;
  };
  return [
    {
      id: 'disk',
      title: 'Disk usage',
      unit: 'bytes',
      by,
      // Pebble can report an underflowed uint64; drop those samples.
      query: `sum by (${g}) (${m('disk_usage_bytes')} < 1e18)`,
    },
    {
      id: 'bytes-in',
      title: 'Bytes written',
      unit: 'Bps',
      by,
      query: `sum by (${g}) (rate(${m('total_bytes_in')}[${w}]))`,
    },
    {
      id: 'debt',
      title: 'Compaction debt',
      unit: 'bytes',
      by,
      query: `sum by (${g}) (${m('compaction_debt_bytes')})`,
    },
    {
      id: 'compactions',
      title: node ? 'Compactions by kind' : 'Compactions',
      unit: 'perMin',
      by: node ? ['table', 'kind'] : by,
      query: node
        ? `sum by (table, kind) (rate(${m('compaction', ['kind!="total"'])}[${w}])) * 60`
        : `sum by (${g}) (rate(${m('compaction', ['kind="total"'])}[${w}])) * 60`,
    },
    {
      id: 'read-amp',
      title: 'Read amplification',
      unit: 'count',
      by,
      query: `max by (${g}) (${m('read_amp')})`,
    },
    {
      id: 'write-amp',
      title: 'Write amplification',
      unit: 'count',
      by,
      query: `max by (${g}) (${m('total_write_amp')})`,
    },
    {
      id: 'cache-hit',
      title: 'Block cache hit ratio',
      unit: 'percent',
      by,
      query: ratio('cache_hits', 'cache_misses'),
    },
    {
      id: 'filter-hit',
      title: 'Bloom filter utility',
      unit: 'percent',
      by,
      query: ratio('filter_hits', 'filter_misses'),
    },
    {
      id: 'cache-size',
      title: 'Block cache size',
      unit: 'bytes',
      by,
      query: `sum by (${g}) (${m('cache_size_bytes')})`,
    },
  ];
};

const clusterCharts = ({ node, window: w }: BuildOptions): ChartDef[] => {
  const applied = `regatta_applied_index${selector([], node)}`;
  const instances = (extra: string[]) =>
    `regatta_memberlist_node_instances${selector(extra, node)}`;
  const probe = (extra: string[]) => `regatta_memberlist_probeNode${selector(extra, node)}`;
  return [
    {
      id: 'applied',
      title: 'Applied index',
      unit: 'count',
      by: ['table', 'node_name'],
      query: `max by (table, node_name) (${applied})`,
    },
    {
      id: 'lag',
      title: 'Apply lag behind the most advanced node',
      unit: 'count',
      by: ['table', 'node_name'],
      query: `max by (table) (regatta_applied_index${selector([])}) - on (table) group_right max by (table, node_name) (${applied})`,
    },
    {
      id: 'apply-rate',
      title: 'Apply rate',
      unit: 'ops',
      by: ['table', 'node_name'],
      query: `sum by (table, node_name) (rate(${applied}[${w}]))`,
    },
    node
      ? {
          id: 'members',
          title: 'Gossip members by state',
          unit: 'count',
          by: ['node_state'],
          query: `sum by (node_state) (${instances([])})`,
        }
      : {
          id: 'members',
          title: 'Alive gossip members seen by node',
          unit: 'count',
          by: ['node_name'],
          query: `sum by (node_name) (${instances(['node_state="alive"'])})`,
        },
    node
      ? {
          id: 'probe',
          title: 'Gossip probe latency',
          unit: 'ms',
          by: ['quantile'],
          query: `max by (quantile) (${probe([])})`,
        }
      : {
          id: 'probe',
          title: 'Gossip probe latency p99',
          unit: 'ms',
          by: ['node_name'],
          query: `max by (node_name) (${probe(['quantile="0.99"'])})`,
        },
  ];
};

export const buildCharts = (tab: MetricsTab, opts: BuildOptions): ChartDef[] =>
  tab === 'traffic'
    ? trafficCharts(opts)
    : tab === 'storage'
      ? storageCharts(opts)
      : clusterCharts(opts);

const kvHandled = (extra: string[] = []) => `grpc_server_handled_total${selector([KV, ...extra])}`;

export const READ_METHODS = ['Range'];
// Txn is counted as a write; read-only transactions are the exception.
export const WRITE_METHODS = ['Put', 'DeleteRange', 'Txn'];

const p99ms = (methods: string[]) =>
  `histogram_quantile(0.99, sum by (le) (rate(grpc_server_handling_seconds_bucket${selector([KV, 'grpc_type="unary"', `grpc_method=~"${methods.join('|')}"`])}[5m]))) * 1000`;

export const HEADLINE = {
  reqps: `sum(rate(${kvHandled()}[5m]))`,
  errorPct: `100 * (sum(rate(${kvHandled(['grpc_code!="OK"'])}[5m])) or vector(0)) / clamp_min(sum(rate(${kvHandled()}[5m])), 1e-9)`,
  readP99ms: p99ms(READ_METHODS),
  writeP99ms: p99ms(WRITE_METHODS),
};
