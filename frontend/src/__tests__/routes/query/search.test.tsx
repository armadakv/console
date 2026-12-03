import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router';

import { sameSearch, validateQuerySearch, watchRedirectSearch } from '../../../routes/query/search';

describe('validateQuerySearch', () => {
  it('coerces router-parsed values and drops unknown ones', () => {
    expect(
      validateQuerySearch({
        table: 'users',
        op: 'SCAN',
        key: 123,
        scan: 'bogus',
        wrev: '42',
        wprev: true,
        wnoput: 'true',
        wmode: 'all',
        drawer: 'open',
        extra: 'x',
      }),
    ).toEqual({
      table: 'users',
      op: 'SCAN',
      key: '123',
      wrev: 42,
      wprev: true,
      wnoput: true,
      wmode: 'all',
      drawer: 'open',
    });
  });

  it('rejects invalid revisions', () => {
    expect(validateQuerySearch({ wrev: -1 })).toEqual({});
    expect(validateQuerySearch({ wrev: 'abc' })).toEqual({});
  });

  it('compares searches ignoring key order and undefined values', () => {
    expect(sameSearch({ table: 'a', op: 'GET' }, { op: 'GET', table: 'a', key: undefined })).toBe(
      true,
    );
    expect(sameSearch({ table: 'a' }, { table: 'b' })).toBe(false);
  });
});

describe('/watch redirect', () => {
  const build = (url: string) => {
    const root = createRootRoute({ component: Outlet });
    const query = createRoute({
      getParentRoute: () => root,
      path: '/query',
      validateSearch: validateQuerySearch,
    });
    const watch = createRoute({
      getParentRoute: () => root,
      path: '/watch',
      validateSearch: validateQuerySearch,
      beforeLoad: ({ search }) => {
        throw redirect({ to: '/query', search: watchRedirectSearch(search) });
      },
    });
    return createRouter({
      routeTree: root.addChildren([query, watch]),
      history: createMemoryHistory({ initialEntries: [url] }),
    });
  };

  it('opens the drawer and starts a watch that names a table', async () => {
    const router = build('/watch?wtable=users&wmode=key&wkey=k1');
    await router.load();
    expect(router.state.location.pathname).toBe('/query');
    expect(router.state.location.search).toEqual({
      wtable: 'users',
      wmode: 'key',
      wkey: 'k1',
      drawer: 'open',
      wlive: true,
    });
  });

  it('only opens the drawer without a table', async () => {
    const router = build('/watch');
    await router.load();
    expect(router.state.location.search).toEqual({ drawer: 'open' });
  });

  it('round-trips search params through the URL', async () => {
    const router = build('/query');
    await router.load();
    await router.navigate({
      to: '/query',
      search: { table: 'users', key: '007', wrev: 5, wprev: true },
    });
    expect(router.state.location.href).toContain('wrev=5');
    const again = build(router.state.location.href);
    await again.load();
    expect(again.state.location.search).toEqual({
      table: 'users',
      key: '007',
      wrev: 5,
      wprev: true,
    });
  });
});
