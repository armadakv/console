import { render, screen } from '@testing-library/react';
import React from 'react';

import HeadlineTiles from '../../../routes/cluster/components/HeadlineTiles';
import { HEADLINE } from '../../../routes/metrics/queries';

import { useMetricsQuery } from '@/hooks/useApi';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search: _search, ...props }: any) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/useApi', () => ({ useMetricsQuery: vi.fn() }));

const vector = (v: string) => ({
  data: {
    status: 'success',
    data: { resultType: 'vector', result: [{ metric: {}, value: [0, v] }] },
  },
  isLoading: false,
});

describe('HeadlineTiles', () => {
  it('shows req/s, error % and read/write p99 linking to the metrics page', () => {
    vi.mocked(useMetricsQuery).mockImplementation(
      (q: string) =>
        ({
          [HEADLINE.reqps]: vector('12.345'),
          [HEADLINE.errorPct]: vector('0.5'),
          [HEADLINE.readP99ms]: vector('1.25'),
          [HEADLINE.writeP99ms]: vector('NaN'),
        })[q] as any,
    );
    render(<HeadlineTiles />);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(4);
    links.forEach((l) => expect(l).toHaveAttribute('href', '/metrics'));
    expect(links[0]).toHaveTextContent('KV req/s12.3 req/s');
    expect(links[1]).toHaveTextContent('Errors0.5%');
    expect(links[2]).toHaveTextContent(/^Read p99\s*1\.\d+ ms$/);
    expect(links[2]).toHaveAttribute('title', 'p99 latency of Range');
    expect(links[3]).toHaveTextContent('Write p99—');
    expect(links[3]).toHaveAttribute('title', 'p99 latency of Put, DeleteRange, Txn');
  });
});
