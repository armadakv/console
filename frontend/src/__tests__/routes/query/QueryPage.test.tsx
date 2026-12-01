import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { QueryWorkbench } from '../../../routes/query/QueryPage';
import type { QuerySearch } from '../../../routes/query/search';

import { MockEventSource } from './mockEventSource';

import * as api from '@/api';

vi.mock('@/hooks/useApi', () => ({
  useTables: () => ({
    data: [
      { id: '1', name: 'users' },
      { id: '2', name: 'orders' },
    ],
    isLoading: false,
  }),
}));

vi.mock('@/hooks/useBreadcrumbs', () => ({ useBreadcrumbs: vi.fn() }));

vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api')>()),
  timedGetKeyValue: vi.fn(),
  timedGetKeyValuePairs: vi.fn(),
  timedPutKeyValuePair: vi.fn(),
  timedDeleteKeyValuePair: vi.fn(),
}));

const mocked = vi.mocked(api);

const renderWorkbench = (search: QuerySearch = {}) => {
  const onSearchChange = vi.fn();
  const client = new QueryClient();
  const utils = render(
    <QueryClientProvider client={client}>
      <QueryWorkbench search={search} onSearchChange={onSearchChange} />
    </QueryClientProvider>,
  );
  return { ...utils, onSearchChange };
};

const lastSearch = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls[fn.mock.calls.length - 1][0];

const diffLine = (diff: HTMLElement, text: string) =>
  Array.from(diff.querySelectorAll('div')).find((d) => d.textContent?.includes(text));

const put = (key: string, rev: number, value: string, prev?: string) => ({
  type: 'PUT',
  key,
  value,
  createRevision: rev,
  modRevision: rev,
  ...(prev !== undefined ? { prevKv: { key, value: prev } } : {}),
});

beforeEach(() => {
  MockEventSource.instances = [];
  vi.stubGlobal('EventSource', MockEventSource);
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  });
  mocked.timedPutKeyValuePair.mockResolvedValue({ data: undefined, queryDurationMs: 1 });
  mocked.timedDeleteKeyValuePair.mockResolvedValue({ data: undefined, queryDurationMs: 1 });
  mocked.timedGetKeyValue.mockResolvedValue({
    data: { key: 'k', value: 'v' },
    queryDurationMs: 1,
  });
  mocked.timedGetKeyValuePairs.mockResolvedValue({
    data: { pairs: [{ key: 'u:1', value: 'a' }], more: false },
    queryDurationMs: 1,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Query page with watch drawer', () => {
  it('keeps the watch streaming across builder executions', async () => {
    const user = userEvent.setup();
    renderWorkbench({ drawer: 'open' });

    await user.click(screen.getByLabelText('Table'));
    await user.click(screen.getByRole('option', { name: 'users' }));
    expect(screen.getByLabelText('Watch table')).toHaveTextContent('users');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    const es = MockEventSource.latest();
    expect(es.url).toBe('/api/watch/users');
    es.emit('created', {}, '1');
    expect(screen.getByRole('status')).toHaveTextContent('Live');

    await user.click(screen.getByRole('button', { name: 'PUT' }));
    await user.type(screen.getByLabelText('Key'), 'u:1');
    await user.click(screen.getByRole('button', { name: /Execute PUT/ }));
    expect(mocked.timedPutKeyValuePair).toHaveBeenCalledWith('users', 'u:1', '');
    es.emit('events', { revision: 2, events: [put('u:1', 2, 'a')] }, '2');

    await user.click(screen.getByRole('button', { name: 'DELETE' }));
    await user.click(screen.getByRole('button', { name: /Execute DELETE/ }));
    await user.click(screen.getByRole('button', { name: 'SCAN' }));
    await user.click(screen.getByRole('button', { name: /Execute SCAN/ }));
    es.emit('events', { revision: 3, events: [put('u:2', 3, 'b')] }, '3');

    expect(es.closed).toBe(false);
    expect(MockEventSource.instances).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Live');
    expect(screen.getByTestId('watch-revision')).toHaveTextContent('3');
    expect(screen.getByText('2 events')).toBeInTheDocument();
  });

  it('loads a watched key into the builder', async () => {
    const user = userEvent.setup();
    renderWorkbench({ drawer: 'open', op: 'SCAN', wtable: 'orders' });
    await user.click(screen.getByRole('button', { name: 'Start' }));
    MockEventSource.latest().emit('events', { revision: 5, events: [put('o:9', 5, 'x')] });

    await user.click(screen.getByRole('button', { name: 'o:9' }));
    expect(screen.getByLabelText('Table')).toHaveTextContent('orders');
    expect(screen.getByLabelText('Key')).toHaveValue('o:9');
    expect(screen.getByRole('button', { name: /Execute GET/ })).toBeInTheDocument();
  });

  it('keeps the operation when it takes a key', async () => {
    const user = userEvent.setup();
    renderWorkbench({ drawer: 'open', op: 'DELETE', table: 'users' });
    await user.click(screen.getByRole('button', { name: 'Start' }));
    MockEventSource.latest().emit('events', { revision: 5, events: [put('u:7', 5, 'x')] });
    await user.click(screen.getByRole('button', { name: 'u:7' }));
    expect(screen.getByRole('button', { name: /Execute DELETE/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Key')).toHaveValue('u:7');
  });

  it('restores builder and watch state from the URL and writes changes back', async () => {
    const user = userEvent.setup();
    const { onSearchChange } = renderWorkbench({
      table: 'users',
      op: 'SCAN',
      scan: 'range',
      start: 'a',
      end: 'm',
      drawer: 'open',
      wmode: 'key',
      wkey: 'k1',
      wrev: 7,
      wprev: true,
      wnoput: true,
    });

    expect(screen.getByLabelText('Table')).toHaveTextContent('users');
    expect(screen.getByLabelText('Start key (inclusive)')).toHaveValue('a');
    expect(screen.getByLabelText('End key (exclusive)')).toHaveValue('m');
    expect(screen.getByLabelText('Watch key')).toHaveValue('k1');
    expect(screen.getByLabelText('Start revision')).toHaveValue('7');
    expect(screen.getByLabelText('Prev value')).toBeChecked();
    expect(screen.getByLabelText('No PUT')).toBeChecked();
    expect(onSearchChange).not.toHaveBeenCalled();
    expect(MockEventSource.instances).toHaveLength(0);

    const watchKeys = screen.getByRole('group', { name: 'Watch keys' });
    await user.click(within(watchKeys).getByRole('button', { name: 'all' }));
    await user.click(
      within(screen.getByRole('group', { name: 'Scan mode' })).getByRole('button', {
        name: 'prefix',
      }),
    );
    expect(lastSearch(onSearchChange)).toEqual({
      table: 'users',
      op: 'SCAN',
      drawer: 'open',
      wmode: 'all',
      wrev: 7,
      wprev: true,
      wnoput: true,
    });
  });

  it('auto-starts once when arriving with wlive', () => {
    const { onSearchChange } = renderWorkbench({
      drawer: 'open',
      wtable: 'users',
      wmode: 'all',
      wlive: true,
    });
    expect(MockEventSource.latest().url).toBe('/api/watch/users');
    expect(lastSearch(onSearchChange).wlive).toBeUndefined();
  });

  it('collapses to a strip that still shows live status and new events', async () => {
    const user = userEvent.setup();
    renderWorkbench({ drawer: 'open', table: 'users' });
    await user.click(screen.getByRole('button', { name: 'Start' }));
    const es = MockEventSource.latest();
    es.emit('created', {}, '1');

    await user.click(screen.getByRole('button', { name: 'Collapse watch drawer' }));
    expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
    es.emit('events', { revision: 2, events: [put('a', 2, '1'), put('b', 2, '2')] }, '2');
    expect(screen.getByRole('status')).toHaveTextContent('Live');
    expect(screen.getByTestId('watch-unseen')).toHaveTextContent('2 new');
    expect(window.localStorage.getItem('armada.watchDrawer.collapsed')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Expand watch drawer' }));
    expect(screen.queryByTestId('watch-unseen')).not.toBeInTheDocument();
    expect(es.closed).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Collapse watch drawer' }));
    await user.click(screen.getByRole('status'));
    expect(screen.getByRole('button', { name: 'Collapse watch drawer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('shows a JSON-aware diff for an expanded event with a previous value', async () => {
    const user = userEvent.setup();
    renderWorkbench({ drawer: 'open', table: 'users', wprev: true });
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(MockEventSource.latest().url).toBe('/api/watch/users?prevKv=true');
    MockEventSource.latest().emit('events', {
      revision: 4,
      events: [put('u:1', 4, '{"name":"bob","age":31}', '{"name":"bob","age":30}')],
    });

    await user.click(screen.getByRole('button', { name: 'u:1' }).closest('tr')!);
    const diff = screen.getByTestId('value-diff');
    expect(screen.getByText(/Diff from previous · JSON/)).toBeInTheDocument();
    expect(diffLine(diff, '"age": 30')).toHaveClass('bg-red-500/10');
    expect(diffLine(diff, '"age": 31')).toHaveClass('bg-green-500/10');
    expect(diffLine(diff, '"name": "bob"')).toHaveClass('text-slate-400');
  });

  it('remembers started watches in the history', async () => {
    const user = userEvent.setup();
    renderWorkbench({ drawer: 'open', table: 'users', wprefix: 'u:' });
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await user.clear(screen.getByLabelText('Watch prefix'));

    await user.click(screen.getByRole('button', { name: /History/ }));
    await user.click(screen.getByRole('button', { name: 'users prefix:"u:"' }));
    expect(screen.getByLabelText('Watch prefix')).toHaveValue('u:');
  });
});

describe('remembered state', () => {
  const historyRows = () => screen.queryAllByTitle('Click to reload this query');

  it('keeps the query history across reloads', async () => {
    const user = userEvent.setup();
    const { unmount } = renderWorkbench({ table: 'users', key: 'k1' });
    await user.click(screen.getByRole('button', { name: /Execute GET/ }));
    expect(historyRows()).toHaveLength(1);
    unmount();

    renderWorkbench({ table: 'users' });
    expect(historyRows()).toHaveLength(1);
    expect(historyRows()[0]).toHaveTextContent('users "k1"');
  });

  it('remembers the last table unless the URL names one', async () => {
    const first = renderWorkbench({ table: 'orders' });
    first.unmount();

    const { onSearchChange, unmount } = renderWorkbench();
    expect(screen.getByLabelText('Table')).toHaveTextContent('orders');
    expect(lastSearch(onSearchChange).table).toBe('orders');
    unmount();

    renderWorkbench({ table: 'users' });
    expect(screen.getByLabelText('Table')).toHaveTextContent('users');
  });

  it('forgets a remembered table that no longer exists', () => {
    window.localStorage.setItem('armada.query.table', 'gone');
    renderWorkbench();
    expect(screen.getByLabelText('Table')).toHaveTextContent('Select a table');
    expect(window.localStorage.getItem('armada.query.table')).toBeNull();
  });

  it('leaves PUT values out of the stored history', async () => {
    const user = userEvent.setup();
    renderWorkbench({ table: 'users', op: 'PUT', key: 'secret' });
    await user.click(screen.getByPlaceholderText('{"key": "value"}'));
    await user.paste('s3cr3t');
    await user.click(screen.getByRole('button', { name: /Execute PUT/ }));

    const raw = window.localStorage.getItem('armada.query.history')!;
    expect(JSON.parse(raw)[0].params.key).toBe('secret');
    expect(raw).not.toContain('s3cr3t');
  });

  it('clears the value when a stored PUT entry is restored', async () => {
    const user = userEvent.setup();
    const first = renderWorkbench({ table: 'users', op: 'PUT', key: 'a' });
    await user.click(screen.getByPlaceholderText('{"key": "value"}'));
    await user.paste('old');
    await user.click(screen.getByRole('button', { name: /Execute PUT/ }));
    first.unmount();

    renderWorkbench({ table: 'users', op: 'PUT', key: 'b' });
    const value = screen.getByPlaceholderText('{"key": "value"}');
    await user.click(value);
    await user.paste('meant for b');
    await user.click(historyRows()[0]);
    expect(screen.getByLabelText('Key')).toHaveValue('a');
    expect(value).toHaveValue('');
  });

  it('ignores a corrupt stored history', () => {
    window.localStorage.setItem('armada.query.history', '{"not":"a list"}');
    renderWorkbench({ table: 'users' });
    expect(historyRows()).toHaveLength(0);
  });

  it('keeps the watch history across reloads', async () => {
    const user = userEvent.setup();
    const { unmount } = renderWorkbench({ drawer: 'open', table: 'users', wprefix: 'u:' });
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    unmount();

    renderWorkbench({ drawer: 'open', table: 'users' });
    await user.click(screen.getByRole('button', { name: /History/ }));
    expect(screen.getByRole('button', { name: 'users prefix:"u:"' })).toBeInTheDocument();
  });
});
