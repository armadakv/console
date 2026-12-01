import { getKeyValue, timedGetKeyValue, timedPutKeyValuePair } from '../../api';

const respond = (body: unknown, headers: Record<string, string>, status = 200) =>
  vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    }),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('timed KV API', () => {
  it('gets a key with slashes through the key query parameter', async () => {
    const fetchMock = respond(
      { pairs: [{ key: 'a/b', value: 'v', createRevision: 3, modRevision: 5 }], more: false },
      { 'X-Query-Duration-Ms': '0.5', 'X-Revision': '9' },
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await timedGetKeyValue('t', 'a/b');
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/api/kv/t');
    expect(url.searchParams.get('key')).toBe('a/b');
    expect(r.revision).toBe(9);
    expect(r.data).toEqual({ key: 'a/b', value: 'v', createRevision: 3, modRevision: 5 });
  });

  it('returns null and the revision for a missing key', async () => {
    vi.stubGlobal('fetch', respond({ pairs: [], more: false }, { 'X-Revision': '9' }));
    const r = await timedGetKeyValue('t', 'k');
    expect(r).toEqual({ data: null, queryDurationMs: 0, revision: 9 });
  });

  it('gets a single pair or null', async () => {
    vi.stubGlobal('fetch', respond({ pairs: [{ key: 'k', value: 'v' }], more: false }, {}));
    expect(await getKeyValue('t', 'k')).toEqual({ key: 'k', value: 'v' });
    vi.stubGlobal('fetch', respond({ pairs: [], more: false }, {}));
    expect(await getKeyValue('t', 'k')).toBeNull();
  });

  it('returns the revision of a write, or none without the header', async () => {
    vi.stubGlobal('fetch', respond({}, { 'X-Revision': '10' }));
    expect((await timedPutKeyValuePair('t', 'k', 'v')).revision).toBe(10);
    vi.stubGlobal('fetch', respond({}, {}));
    expect((await timedPutKeyValuePair('t', 'k', 'v')).revision).toBeUndefined();
  });
});
