import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import ScanResultsTable from '../../../routes/query/components/ScanResultsTable';

const row = (key: string) => screen.getByText(key).closest('tr')!;
const toggle = (key: string) =>
  within(row(key)).getByRole('button', { name: /Expand row|Collapse row/ });

describe('ScanResultsTable', () => {
  it('renders empty state when pairs=[]', () => {
    render(<ScanResultsTable pairs={[]} />);
    expect(screen.getByText(/No keys found/i)).toBeInTheDocument();
  });

  it('renders empty state when pairs is undefined', () => {
    render(<ScanResultsTable />);
    expect(screen.getByText(/No keys found/i)).toBeInTheDocument();
  });

  it('renders a row per pair', () => {
    const pairs = [
      { key: 'foo', value: 'bar' },
      { key: 'baz', value: 'qux' },
    ];
    render(<ScanResultsTable pairs={pairs} />);
    expect(screen.getByText('foo')).toBeInTheDocument();
    expect(screen.getByText('baz')).toBeInTheDocument();
  });

  it('expands a row into the value viewer and collapses it again', async () => {
    const user = userEvent.setup();
    render(<ScanResultsTable pairs={[{ key: 'k1', value: '{"a":1}' }]} />);
    expect(toggle('k1')).toHaveAttribute('aria-expanded', 'false');
    await user.click(row('k1'));
    expect(toggle('k1')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Value · JSON/)).toBeInTheDocument();
    await user.click(row('k1'));
    expect(screen.queryByText(/Value · JSON/)).not.toBeInTheDocument();
  });

  it('expands and collapses a row from the keyboard', async () => {
    const user = userEvent.setup();
    render(<ScanResultsTable pairs={[{ key: 'k1', value: '{"a":1}' }]} />);
    toggle('k1').focus();
    await user.keyboard('{Enter}');
    expect(toggle('k1')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Value · JSON/)).toBeInTheDocument();
    await user.keyboard(' ');
    expect(toggle('k1')).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a key in the builder without expanding the row', async () => {
    const user = userEvent.setup();
    const onOpenKey = vi.fn();
    render(<ScanResultsTable pairs={[{ key: 'k1', value: 'v' }]} onOpenKey={onOpenKey} />);
    await user.click(screen.getByRole('button', { name: 'k1' }));
    expect(onOpenKey).toHaveBeenCalledWith('k1');
    expect(toggle('k1')).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows pair count and the more badge in the toolbar', () => {
    render(
      <ScanResultsTable
        more
        pairs={[
          { key: 'a', value: '1' },
          { key: 'b', value: '2' },
        ]}
      />,
    );
    expect(screen.getByText(/2 keys/i)).toBeInTheDocument();
    expect(screen.getByText('more results available')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
  });
});
