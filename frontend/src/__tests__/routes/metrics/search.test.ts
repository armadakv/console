import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';

import { validateMetricsSearch } from '../../../routes/metrics/search';

describe('validateMetricsSearch', () => {
  it('keeps known values and drops the rest', () => {
    expect(validateMetricsSearch({ tab: 'storage', node: 'n1', range: '6h', x: 1 })).toEqual({
      tab: 'storage',
      node: 'n1',
      range: '6h',
    });
    expect(validateMetricsSearch({ tab: 'bogus', range: '2h', node: '' })).toEqual({});
  });

  it('round-trips through the URL', async () => {
    const build = (url: string) => {
      const root = createRootRoute({ component: Outlet });
      const metrics = createRoute({
        getParentRoute: () => root,
        path: '/metrics',
        validateSearch: validateMetricsSearch,
      });
      return createRouter({
        routeTree: root.addChildren([metrics]),
        history: createMemoryHistory({ initialEntries: [url] }),
      });
    };
    const router = build('/metrics');
    await router.load();
    await router.navigate({
      to: '/metrics',
      search: { tab: 'cluster', node: '123', range: '24h' },
    });
    const again = build(router.state.location.href);
    await again.load();
    expect(again.state.location.search).toEqual({ tab: 'cluster', node: '123', range: '24h' });
  });
});
