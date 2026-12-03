import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import QueryResults from '../../../routes/query/components/QueryResults';

const makeResult = (overrides: any = {}): any => ({
  data: { key: 'foo', value: 'bar' },
  ...overrides,
  // entry must come after ...overrides so that the merged entry always has timestamp etc.
  entry: {
    id: '1',
    operation: 'GET',
    table: 'users',
    params: { key: 'foo' },
    status: 'success',
    duration: 2.5,
    timestamp: new Date('2024-01-01T12:00:00'),
    resultCount: 1,
    error: undefined,
    ...overrides.entry,
  },
});

describe('QueryResults', () => {
  it('shows empty state when result=null and not loading', () => {
    render(<QueryResults result={null} isLoading={false} />);
    expect(screen.getByText('Run a query to see results')).toBeInTheDocument();
  });

  it('shows loading spinner when isLoading=true', () => {
    render(<QueryResults result={null} isLoading={true} />);
    expect(screen.getByText('Executing query…')).toBeInTheDocument();
  });

  it('shows GET result with key, CodeHighlighter, and copy button', () => {
    render(<QueryResults result={makeResult()} isLoading={false} />);
    expect(screen.getByText('foo')).toBeInTheDocument();
    expect(screen.getByText('bar')).toBeInTheDocument();
    expect(screen.getByTitle('Copy key')).toBeInTheDocument();
  });

  it('shows the read revision and the key revisions of a GET', () => {
    render(
      <QueryResults
        result={makeResult({
          data: { key: 'foo', value: 'bar', createRevision: 3, modRevision: 5 },
          entry: { revision: 9 },
        })}
        isLoading={false}
      />,
    );
    expect(screen.getByTestId('result-revision')).toHaveTextContent('9');
    expect(screen.getByTestId('key-revisions')).toHaveTextContent('Created 3 · Modified 5');
  });

  it('shows revision columns for SCAN results', () => {
    const result = makeResult({
      entry: { operation: 'SCAN', params: {}, resultCount: 1, revision: 12 },
      data: [{ key: 'a', value: '1', createRevision: 4, modRevision: 11 }],
    });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByRole('columnheader', { name: 'Rev' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Created' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '11' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '4' })).toBeInTheDocument();
  });

  it('shows the revision of a write', () => {
    const result = makeResult({
      entry: { operation: 'PUT', params: { key: 'mykey' }, revision: 13 },
    });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByText(/at revision/)).toHaveTextContent('at revision 13');
  });

  it('shows ScanResultsTable for SCAN success result', () => {
    const result = makeResult({
      entry: { operation: 'SCAN', params: {}, resultCount: 2 },
      data: [
        { key: 'a', value: '1' },
        { key: 'b', value: '2' },
      ],
    });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByText(/2 keys/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy all as JSON/ })).toBeInTheDocument();
  });

  it('shows "Key written successfully" for PUT success', () => {
    const result = makeResult({ entry: { operation: 'PUT', params: { key: 'mykey' } } });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByText('Key written successfully')).toBeInTheDocument();
    expect(screen.getByText('"mykey"')).toBeInTheDocument();
  });

  it('shows "Key deleted successfully" for DELETE success', () => {
    const result = makeResult({ entry: { operation: 'DELETE', params: { key: 'mykey' } } });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByText('Key deleted successfully')).toBeInTheDocument();
  });

  it('shows error display on error status', () => {
    const result = makeResult({ entry: { status: 'error', error: 'something went wrong' } });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByText('Query failed')).toBeInTheDocument();
    expect(screen.getByText('something went wrong')).toBeInTheDocument();
  });

  it('shows OperationBadge with correct operation in StatusBar', () => {
    const result = makeResult({ entry: { operation: 'SCAN', params: {} }, data: [] });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByText('SCAN')).toBeInTheDocument();
  });

  it('shows singular "result" when resultCount=1', () => {
    render(<QueryResults result={makeResult({ entry: { resultCount: 1 } })} isLoading={false} />);
    expect(screen.getByText('1 result')).toBeInTheDocument();
  });

  it('shows plural "results" when resultCount=2', () => {
    const result = makeResult({
      entry: { operation: 'SCAN', params: {}, resultCount: 2 },
      data: [
        { key: 'a', value: '1' },
        { key: 'b', value: '2' },
      ],
    });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.getByText('2 results')).toBeInTheDocument();
  });

  it('does not show resultCount section when resultCount is undefined', () => {
    const result = makeResult({ entry: { resultCount: undefined } });
    render(<QueryResults result={result} isLoading={false} />);
    expect(screen.queryByText(/\d+ results?$/)).not.toBeInTheDocument();
  });

  it('does not show result body while loading even if result is present', () => {
    const result = makeResult();
    render(<QueryResults result={result} isLoading={true} />);
    expect(screen.queryByText('GET')).not.toBeInTheDocument();
    expect(screen.getByText('Executing query…')).toBeInTheDocument();
  });
});

// ── LatencyBadge tests (via the results header) ───────────────────────────────────────

const renderWithDuration = (ms: number) =>
  render(<QueryResults result={makeResult({ entry: { duration: ms } })} isLoading={false} />);

describe('LatencyBadge', () => {
  it('shows 3-decimal format when <1ms', () => {
    renderWithDuration(0.456);
    expect(screen.getByText('0.456ms')).toBeInTheDocument();
  });

  it('shows 2-decimal format when 1-5ms', () => {
    renderWithDuration(2.5);
    expect(screen.getByText('2.50ms')).toBeInTheDocument();
  });

  it('shows 1-decimal format when 5-50ms', () => {
    renderWithDuration(12.3);
    expect(screen.getByText('12.3ms')).toBeInTheDocument();
  });

  it('shows rounded integer when ≥50ms', () => {
    renderWithDuration(73.7);
    expect(screen.getByText('74ms')).toBeInTheDocument();
  });
});

describe('QueryResults — open key', () => {
  it('passes a scan row key to onOpenKey', async () => {
    const onOpenKey = vi.fn();
    const result = makeResult({
      entry: { operation: 'SCAN', params: {}, resultCount: 1 },
      data: [{ key: 'user:1', value: 'x' }],
    });
    render(<QueryResults result={result} isLoading={false} onOpenKey={onOpenKey} />);
    await userEvent.click(screen.getByTitle('Open in query builder'));
    expect(onOpenKey).toHaveBeenCalledWith('user:1');
  });
});
