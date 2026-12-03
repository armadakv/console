import { act, renderHook } from '@testing-library/react';

import { MockEventSource } from './mockEventSource';

import { watchUrl } from '@/api';
import { useWatch } from '@/hooks/useWatch';

const put = (key: string, rev: number, value = 'v') => ({
  type: 'PUT',
  key,
  value,
  createRevision: rev,
  modRevision: rev,
});

beforeEach(() => {
  MockEventSource.instances = [];
  vi.stubGlobal('EventSource', MockEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('watchUrl', () => {
  it('encodes the selection, revision, prev value and filters', () => {
    expect(watchUrl({ table: 't 1', mode: 'prefix', prefix: 'a/', rev: 5, prevKv: true })).toBe(
      '/api/watch/t%201?prefix=a%2F&rev=5&prevKv=true',
    );
    expect(watchUrl({ table: 't', mode: 'range', start: 'a', end: 'b', noDelete: true })).toBe(
      '/api/watch/t?start=a&end=b&filter=nodelete',
    );
    expect(watchUrl({ table: 't', mode: 'key', key: 'k', noPut: true })).toBe(
      '/api/watch/t?key=k&filter=noput',
    );
    expect(watchUrl({ table: 't', mode: 'all', prefix: 'ignored' })).toBe('/api/watch/t');
  });
});

describe('useWatch', () => {
  it('tracks connection state, events and progress', () => {
    const { result } = renderHook(() => useWatch());
    act(() => result.current.start({ table: 't', mode: 'all' }));
    expect(result.current.status).toBe('connecting');

    const es = MockEventSource.latest();
    expect(es.url).toBe('/api/watch/t');
    es.emit('created', {}, '2');
    expect(result.current.status).toBe('live');
    expect(result.current.lastRevision).toBe(2);

    es.emit('events', { revision: 4, events: [put('a', 3), put('b', 4)] }, '4');
    expect(result.current.events.map((e) => e.key)).toEqual(['a', 'b']);
    expect(result.current.lastRevision).toBe(4);

    es.emit('progress', { revision: 9 }, '9');
    expect(result.current.lastRevision).toBe(9);
    expect(result.current.lastProgressAt).not.toBeNull();

    es.fail(MockEventSource.CONNECTING);
    expect(result.current.status).toBe('reconnecting');
    es.emit('created', {});
    expect(result.current.status).toBe('live');
  });

  it('caps the buffer', () => {
    const { result } = renderHook(() => useWatch(3));
    act(() => result.current.start({ table: 't', mode: 'all' }));
    const es = MockEventSource.latest();
    es.emit('events', { revision: 5, events: [1, 2, 3, 4, 5].map((r) => put(`k${r}`, r)) });
    expect(result.current.events.map((e) => e.key)).toEqual(['k3', 'k4', 'k5']);
  });

  it('keeps buffering while paused', () => {
    const { result } = renderHook(() => useWatch());
    act(() => result.current.start({ table: 't', mode: 'all' }));
    const es = MockEventSource.latest();
    es.emit('events', { revision: 1, events: [put('a', 1)] });

    act(() => result.current.setPaused(true));
    es.emit('events', { revision: 2, events: [put('b', 2)] });
    expect(result.current.events).toHaveLength(1);
    expect(result.current.pending).toBe(1);

    act(() => result.current.setPaused(false));
    expect(result.current.events.map((e) => e.key)).toEqual(['a', 'b']);
    expect(result.current.pending).toBe(0);
  });

  it('closes on compaction cancel', () => {
    const { result } = renderHook(() => useWatch());
    act(() => result.current.start({ table: 't', mode: 'all', rev: 1 }));
    const es = MockEventSource.latest();
    es.emit('canceled', { compactRevision: 10, reason: 'compacted' });
    expect(result.current.status).toBe('canceled');
    expect(result.current.canceled).toEqual({ compactRevision: 10, reason: 'compacted' });
    expect(es.closed).toBe(true);
  });

  it('closes on failure and when the stream cannot be opened', () => {
    const { result } = renderHook(() => useWatch());
    act(() => result.current.start({ table: 't', mode: 'all' }));
    MockEventSource.latest().emit('failed', { message: 'table not found' });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('table not found');
    expect(MockEventSource.latest().closed).toBe(true);

    act(() => result.current.start({ table: 't', mode: 'all' }));
    expect(result.current.error).toBeNull();
    MockEventSource.latest().fail(MockEventSource.CLOSED);
    expect(result.current.status).toBe('error');
  });

  it('closes on stop and unmount, ignoring stale streams', () => {
    const { result, unmount } = renderHook(() => useWatch());
    act(() => result.current.start({ table: 't', mode: 'all' }));
    const first = MockEventSource.latest();
    act(() => result.current.stop());
    expect(first.closed).toBe(true);
    expect(result.current.status).toBe('stopped');
    first.emit('events', { revision: 1, events: [put('a', 1)] });
    expect(result.current.events).toHaveLength(0);

    act(() => result.current.start({ table: 't', mode: 'all' }));
    const second = MockEventSource.latest();
    unmount();
    expect(second.closed).toBe(true);
  });
});
