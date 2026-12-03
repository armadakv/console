import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import React, { lazy, Suspense } from 'react';

import App from './App';
import { LoadingState } from './components/shared/LoadingState';
import { validateMetricsSearch } from './routes/metrics/search';
import { validateQuerySearch, watchRedirectSearch } from './routes/query/search';

const ClusterPage = lazy(() => import('./routes/cluster/ClusterPage'));
const NodesPage = lazy(() => import('./routes/nodes/NodesPage'));
const NodePage = lazy(() => import('./routes/nodes/NodePage'));
const QueryPage = lazy(() => import('./routes/query/QueryPage'));
const MetricsPage = lazy(() => import('./routes/metrics/MetricsPage'));
const SettingsPage = lazy(() => import('./routes/settings/SettingsPage'));

const Lazy: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Suspense fallback={<LoadingState />}>{children}</Suspense>
);

export const rootRoute = createRootRoute({ component: App });

export const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => (
    <Lazy>
      <ClusterPage />
    </Lazy>
  ),
});

export const nodesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/nodes',
  component: () => (
    <Lazy>
      <NodesPage />
    </Lazy>
  ),
});

export const nodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/nodes/$nodeId',
  component: () => (
    <Lazy>
      <NodePage />
    </Lazy>
  ),
});

export const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: () => (
    <Lazy>
      <SettingsPage />
    </Lazy>
  ),
});

export const queryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/query',
  validateSearch: validateQuerySearch,
  component: () => (
    <Lazy>
      <QueryPage />
    </Lazy>
  ),
});

export const watchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/watch',
  validateSearch: validateQuerySearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/query', search: watchRedirectSearch(search) });
  },
});

export const metricsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/metrics',
  validateSearch: validateMetricsSearch,
  component: () => (
    <Lazy>
      <MetricsPage />
    </Lazy>
  ),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  nodesRoute,
  nodeRoute,
  queryRoute,
  metricsRoute,
  watchRoute,
  settingsRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
