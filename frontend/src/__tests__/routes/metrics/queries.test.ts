import { formatValue } from '../../../routes/metrics/format';
import { buildCharts, HEADLINE, RANGE_SPEC, selector } from '../../../routes/metrics/queries';

const byId = (tab: Parameters<typeof buildCharts>[0], node?: string, window = '2m') =>
  Object.fromEntries(buildCharts(tab, { node, window }).map((c) => [c.id, c]));

describe('metric queries', () => {
  it('filters by node or drops samples without one', () => {
    expect(selector(['a="b"'])).toBe('{a="b", node_id!=""}');
    expect(selector([], 'n1')).toBe('{node_id="n1"}');
    expect(selector([], 'we"ird')).toBe('{node_id="we\\"ird"}');
  });

  it('builds traffic queries', () => {
    const c = byId('traffic');
    expect(c['req-method'].query).toBe(
      'sum by (grpc_method) (rate(grpc_server_handled_total{grpc_service="regatta.v1.KV", node_id!=""}[2m]))',
    );
    expect(c['errors'].query).toBe(
      'sum by (grpc_code) (rate(grpc_server_handled_total{grpc_code!="OK", grpc_service!~"regatta.v1.Metrics|regatta.v1.Cluster|grpc.reflection.*", node_id!=""}[2m]))',
    );
    expect(c['p99-method'].query).toBe(
      'histogram_quantile(0.99, sum by (le, grpc_method) (rate(grpc_server_handling_seconds_bucket{grpc_service="regatta.v1.KV", grpc_type="unary", node_id!=""}[2m]))) * 1000',
    );
    expect(byId('traffic', 'n1', '5m')['p50-method'].query).toContain('node_id="n1"}[5m]');
  });

  it('builds storage queries split by node only for all nodes', () => {
    const all = byId('storage');
    expect(all['cache-hit'].by).toEqual(['table', 'node_name']);
    expect(all['cache-hit'].query).toBe(
      '100 * sum by (table, node_name) (rate(regatta_table_storage_cache_hits{node_id!=""}[2m])) / clamp_min(sum by (table, node_name) (rate(regatta_table_storage_cache_hits{node_id!=""}[2m])) + sum by (table, node_name) (rate(regatta_table_storage_cache_misses{node_id!=""}[2m])), 1e-9)',
    );
    expect(all['disk'].query).toContain('< 1e18');
    expect(all['compactions'].query).toContain('kind="total"');
    const one = byId('storage', 'n1');
    expect(one['cache-hit'].by).toEqual(['table']);
    expect(one['compactions'].query).toBe(
      'sum by (table, kind) (rate(regatta_table_storage_compaction{kind!="total", node_id="n1"}[2m])) * 60',
    );
  });

  it('builds cluster queries with lag against all nodes', () => {
    expect(byId('cluster', 'n1')['lag'].query).toBe(
      'max by (table) (regatta_applied_index{node_id!=""}) - on (table) group_right max by (table, node_name) (regatta_applied_index{node_id="n1"})',
    );
    expect(byId('cluster')['probe'].query).toBe(
      'max by (node_name) (regatta_memberlist_probeNode{quantile="0.99", node_id!=""})',
    );
    expect(byId('cluster', 'n1')['members'].by).toEqual(['node_state']);
  });

  it('builds headline queries', () => {
    expect(HEADLINE.errorPct).toBe(
      '100 * (sum(rate(grpc_server_handled_total{grpc_service="regatta.v1.KV", grpc_code!="OK", node_id!=""}[5m])) or vector(0)) / clamp_min(sum(rate(grpc_server_handled_total{grpc_service="regatta.v1.KV", node_id!=""}[5m])), 1e-9)',
    );
  });

  it('splits headline p99 into reads and writes', () => {
    expect(HEADLINE.readP99ms).toBe(
      'histogram_quantile(0.99, sum by (le) (rate(grpc_server_handling_seconds_bucket{grpc_service="regatta.v1.KV", grpc_type="unary", grpc_method=~"Range", node_id!=""}[5m]))) * 1000',
    );
    expect(HEADLINE.writeP99ms).toContain('grpc_method=~"Put|DeleteRange|Txn"');
  });

  it('keeps rate windows at least 2m', () => {
    for (const r of Object.values(RANGE_SPEC)) expect(parseInt(r.window)).toBeGreaterThanOrEqual(2);
  });
});

describe('formatValue', () => {
  it('formats units', () => {
    expect(formatValue('reqps', 1.234)).toBe('1.23 req/s');
    expect(formatValue('ms', 0.5)).toBe('0.50 ms');
    expect(formatValue('ms', 2500)).toBe('2.50 s');
    expect(formatValue('percent', 99.95)).toBe('100.0%');
    expect(formatValue('bytes', 3 * 1024 * 1024)).toBe('3.00 MiB');
    expect(formatValue('Bps', 512)).toBe('512 B/s');
    expect(formatValue('count', 143471)).toBe('143k');
    expect(formatValue('ms', NaN)).toBe('—');
  });
});
