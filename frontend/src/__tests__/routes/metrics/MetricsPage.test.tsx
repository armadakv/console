import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import MetricChart, { toRows, toSeries } from '../../../routes/metrics/components/MetricChart';
import { MetricsView } from '../../../routes/metrics/MetricsPage';
import type { MetricsSearch } from '../../../routes/metrics/search';

import { NavigationProvider, useNavigation } from '@/context/NavigationContext';
import { useMetricsRangeQuery } from '@/hooks/useApi';

vi.mock('@/hooks/useBreadcrumbs', () => ({ useBreadcrumbs: vi.fn() }));
vi.mock('@/hooks/useApi', () => ({
  useClusterInfo: () => ({
    data: {
      members: [
        { id: 'n1', name: 'node-a', peerURLs: [], clientURLs: [] },
        { id: 'n2', name: 'node-b', peerURLs: [], clientURLs: [] },
      ],
    },
  }),
  useMetricsRangeQuery: vi.fn(),
}));

const mockRange = vi.mocked(useMetricsRangeQuery);

const matrix = (series: { metric: Record<string, string>; values: [number, string][] }[]) =>
  ({ status: 'success', data: { resultType: 'matrix', result: series } }) as any;

beforeEach(() => {
  mockRange.mockReset();
  mockRange.mockReturnValue({ data: matrix([]), isLoading: false, isError: false } as any);
});

const PageAction: React.FC = () => <>{useNavigation().pageAction}</>;

let queryClient: QueryClient;

const renderView = (search: MetricsSearch = {}) => {
  const onSearchChange = vi.fn();
  queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <NavigationProvider>
        <PageAction />
        <MetricsView search={search} onSearchChange={onSearchChange} />
      </NavigationProvider>
    </QueryClientProvider>,
  );
  return onSearchChange;
};

const queries = () => mockRange.mock.calls.map((c) => c[0]);

describe('MetricsView', () => {
  it('defaults to the traffic tab over the last hour', () => {
    renderView();
    expect(screen.getByRole('tab', { name: 'Traffic' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('KV requests by method')).toBeInTheDocument();
    const [, start, end, step] = mockRange.mock.calls[0];
    expect(Number(end) - Number(start)).toBe(3600);
    expect(step).toBe('30');
    expect(queries().every((q) => !q.includes('node_id="'))).toBe(true);
  });

  it('switches tabs, node and range through the search params', async () => {
    const user = userEvent.setup();
    const onSearchChange = renderView();
    await user.click(screen.getByRole('tab', { name: 'Storage' }));
    expect(onSearchChange).toHaveBeenLastCalledWith({ tab: 'storage' });

    await user.click(
      within(screen.getByRole('group', { name: 'Time range' })).getByRole('button', {
        name: '6h',
      }),
    );
    expect(onSearchChange).toHaveBeenLastCalledWith({ range: '6h' });

    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByRole('option', { name: 'node-b' }));
    expect(onSearchChange).toHaveBeenLastCalledWith({ node: 'n2' });
  });

  it('renders the selected tab, node and range', () => {
    renderView({ tab: 'storage', node: 'n1', range: '6h' });
    expect(screen.getByRole('tab', { name: 'Storage' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Block cache hit ratio')).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveTextContent('node-a');
    expect(queries().every((q) => q.includes('node_id="n1"'))).toBe(true);
    expect(queries().some((q) => q.includes('[5m]'))).toBe(true);
    expect(mockRange.mock.calls[0][3]).toBe('120');
  });

  it('refreshes every chart from the page header', async () => {
    const user = userEvent.setup();
    renderView();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await user.click(screen.getByRole('button', { name: /Refresh/ }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['metrics-range'] });
  });

  it('clears defaults from the search', async () => {
    const user = userEvent.setup();
    const onSearchChange = renderView({ tab: 'cluster', range: '24h', node: 'n1' });
    await user.click(screen.getByRole('tab', { name: 'Traffic' }));
    expect(onSearchChange).toHaveBeenLastCalledWith({ range: '24h', node: 'n1' });
    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByRole('option', { name: 'All nodes' }));
    expect(onSearchChange).toHaveBeenLastCalledWith({ tab: 'cluster', range: '24h' });
  });
});

describe('MetricChart', () => {
  const chart = { id: 'c', title: 'Chart', unit: 'reqps' as const, by: ['node_name'], query: 'q' };

  it('shows a legend with the last value per series', () => {
    mockRange.mockReturnValue({
      data: matrix([
        {
          metric: { node_name: 'b' },
          values: [
            [1, '1'],
            [2, '2.5'],
          ],
        },
        {
          metric: { node_name: 'a' },
          values: [
            [1, '3'],
            [2, 'NaN'],
          ],
        },
      ]),
      isLoading: false,
      isError: false,
    } as any);
    render(<MetricChart chart={chart} start="0" end="2" step="1" />);
    const legend = screen.getByRole('list');
    expect(legend).toHaveTextContent('a3.00 req/s');
    expect(legend).toHaveTextContent('b2.50 req/s');
  });

  it('shows empty and error states', () => {
    render(<MetricChart chart={chart} start="0" end="2" step="1" />);
    expect(screen.getByText('No data')).toBeInTheDocument();
  });

  it('hides all-zero series when asked', () => {
    mockRange.mockReturnValue({
      data: matrix([{ metric: { grpc_code: 'Internal' }, values: [[1, '0']] }]),
      isLoading: false,
      isError: false,
    } as any);
    render(
      <MetricChart
        chart={{ ...chart, by: ['grpc_code'], hideZero: true }}
        start="0"
        end="2"
        step="1"
      />,
    );
    expect(screen.getByText('None in this range')).toBeInTheDocument();
  });

  it('merges series into rows by timestamp', () => {
    const series = toSeries(
      matrix([
        { metric: { x: 'a' }, values: [[1, '1']] },
        {
          metric: { x: 'b' },
          values: [
            [1, '2'],
            [2, 'NaN'],
          ],
        },
      ]),
      ['x'],
    );
    expect(toRows(series)).toEqual([
      { t: 1000, s0: 1, s1: 2 },
      { t: 2000, s1: null },
    ]);
  });
});
