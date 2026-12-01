import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import QueryPanel from './components/QueryPanel';
import QueryResults from './components/QueryResults';
import { type QuerySearch, sameSearch } from './search';
import { type WatchConfig, watchConfigFromSearch, watchConfigToSearch } from './watch/watchConfig';
import WatchDrawer from './watch/WatchDrawer';

import * as api from '@/api';
import { useTables } from '@/hooks/useApi';
import { useBreadcrumbs } from '@/hooks/useBreadcrumbs';
import type { KeyValuePair } from '@/types/index';
import { loadJSON, loadString, saveJSON, saveString } from '@/utils/storage';

export type Operation = 'GET' | 'SCAN' | 'PUT' | 'DELETE';
export type ScanMode = 'prefix' | 'range';

export interface QueryParams {
  key?: string;
  scanMode?: ScanMode;
  prefix?: string;
  rangeStart?: string;
  rangeEnd?: string;
  putValue?: string;
}

export interface QueryHistoryEntry {
  id: string;
  timestamp: Date;
  operation: Operation;
  table: string;
  params: QueryParams;
  status: 'success' | 'error';
  duration: number;
  revision?: number;
  resultCount?: number;
  error?: string;
}

export interface QueryResultState {
  entry: QueryHistoryEntry;
  data?: KeyValuePair | KeyValuePair[] | null;
  more?: boolean;
}

const DRAWER_STORAGE_KEY = 'armada.watchDrawer.collapsed';
const HISTORY_STORAGE_KEY = 'armada.query.history';
const TABLE_STORAGE_KEY = 'armada.query.table';
const HISTORY_LIMIT = 20;

type StoredEntry = Omit<QueryHistoryEntry, 'timestamp'> & { timestamp: string };

const isStoredHistory = (v: unknown): v is StoredEntry[] =>
  Array.isArray(v) &&
  v.every(
    (e) =>
      e &&
      typeof e === 'object' &&
      typeof e.id === 'string' &&
      typeof e.table === 'string' &&
      typeof e.operation === 'string' &&
      typeof e.timestamp === 'string' &&
      e.params &&
      typeof e.params === 'object',
  );

const loadHistory = (): QueryHistoryEntry[] =>
  loadJSON(HISTORY_STORAGE_KEY, [], isStoredHistory)
    .slice(0, HISTORY_LIMIT)
    .map((e) => ({ ...e, timestamp: new Date(e.timestamp) }));

// PUT values are never stored.
const saveHistory = (history: QueryHistoryEntry[]) =>
  saveJSON(
    HISTORY_STORAGE_KEY,
    history.map((e) => ({ ...e, params: { ...e.params, putValue: undefined } })),
  );

const loadCollapsed = (search: QuerySearch) => {
  if (search.drawer) return search.drawer === 'closed';
  try {
    return window.localStorage.getItem(DRAWER_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
};

const takesKey = (op: Operation) => op !== 'SCAN';

interface QueryWorkbenchProps {
  search: QuerySearch;
  onSearchChange: (search: QuerySearch) => void;
}

export const QueryWorkbench: React.FC<QueryWorkbenchProps> = ({ search, onSearchChange }) => {
  // Form state
  // The URL wins over the table remembered by this browser.
  const [table, setTable] = useState(() => search.table ?? loadString(TABLE_STORAGE_KEY) ?? '');
  const tableFromStorage = useRef(!search.table && !!table);
  const { data: tables } = useTables();
  const [operation, setOperation] = useState<Operation>(search.op ?? 'GET');
  const [key, setKey] = useState(search.key ?? '');
  const [scanMode, setScanMode] = useState<ScanMode>(search.scan ?? 'prefix');
  const [prefix, setPrefix] = useState(search.prefix ?? '');
  const [rangeStart, setRangeStart] = useState(search.start ?? '');
  const [rangeEnd, setRangeEnd] = useState(search.end ?? '');
  const [putValue, setPutValue] = useState('');

  // Watch drawer state
  const [watchConfig, setWatchConfig] = useState<WatchConfig>(() => watchConfigFromSearch(search));
  const [collapsed, setCollapsed] = useState(() => loadCollapsed(search));
  const [autoStart] = useState(() => !!search.wlive);

  // Execution state
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [result, setResult] = useState<QueryResultState | null>(null);
  const [history, setHistory] = useState<QueryHistoryEntry[]>(loadHistory);

  const queryClient = useQueryClient();
  useBreadcrumbs([{ label: 'Query', current: true }]);

  const executeQuery = useCallback(async () => {
    if (!table) return;

    setIsLoading(true);
    const startTime = Date.now();

    const params: QueryParams = {};
    switch (operation) {
      case 'GET':
      case 'DELETE':
        params.key = key;
        break;
      case 'SCAN':
        params.scanMode = scanMode;
        params.prefix = prefix;
        params.rangeStart = rangeStart;
        params.rangeEnd = rangeEnd;
        break;
      case 'PUT':
        params.key = key;
        params.putValue = putValue;
        break;
    }

    try {
      let data: KeyValuePair | KeyValuePair[] | null = null;
      let more: boolean | undefined;
      let queryDurationMs: number;
      let revision: number | undefined;

      switch (operation) {
        case 'GET': {
          const r = await api.timedGetKeyValue(table, key);
          data = r.data;
          queryDurationMs = r.queryDurationMs;
          revision = r.revision;
          break;
        }
        case 'SCAN': {
          const r = await api.timedGetKeyValuePairs(
            table,
            scanMode === 'prefix' ? prefix : '',
            scanMode === 'range' ? rangeStart : '',
            scanMode === 'range' ? rangeEnd : '',
          );
          data = r.data.pairs;
          more = r.data.more;
          queryDurationMs = r.queryDurationMs;
          revision = r.revision;
          break;
        }
        case 'PUT': {
          const r = await api.timedPutKeyValuePair(table, key, putValue);
          queryDurationMs = r.queryDurationMs;
          revision = r.revision;
          queryClient.invalidateQueries({ queryKey: ['keyValuePairs', table] });
          break;
        }
        case 'DELETE': {
          const r = await api.timedDeleteKeyValuePair(table, key);
          queryDurationMs = r.queryDurationMs;
          revision = r.revision;
          queryClient.invalidateQueries({ queryKey: ['keyValuePairs', table] });
          break;
        }
      }

      const entry: QueryHistoryEntry = {
        id: Math.random().toString(36).slice(2),
        timestamp: new Date(),
        operation,
        table,
        params,
        status: 'success',
        duration: queryDurationMs!,
        revision,
        resultCount: Array.isArray(data) ? data.length : data ? 1 : undefined,
      };

      setResult({ entry, data, more });
      setHistory((prev) => [entry, ...prev].slice(0, HISTORY_LIMIT));
    } catch (err) {
      const duration = parseFloat((Date.now() - startTime).toFixed(3));
      const errorMessage =
        err instanceof Error ? err.message : (err as any)?.message || 'An unknown error occurred';

      const entry: QueryHistoryEntry = {
        id: Math.random().toString(36).slice(2),
        timestamp: new Date(),
        operation,
        table,
        params,
        status: 'error',
        duration,
        error: errorMessage,
      };

      setResult({ entry });
      setHistory((prev) => [entry, ...prev].slice(0, HISTORY_LIMIT));
    } finally {
      setIsLoading(false);
    }
  }, [table, operation, key, scanMode, prefix, rangeStart, rangeEnd, putValue, queryClient]);

  const loadMore = useCallback(async () => {
    if (!result || !Array.isArray(result.data) || result.data.length === 0) return;

    setIsLoadingMore(true);
    const cursor = result.data[result.data.length - 1].key;
    const { params } = result.entry;

    try {
      const r = await api.timedGetKeyValuePairs(
        result.entry.table,
        params.scanMode === 'prefix' ? (params.prefix ?? '') : '',
        params.scanMode === 'range' ? (params.rangeStart ?? '') : '',
        params.scanMode === 'range' ? (params.rangeEnd ?? '') : '',
        cursor,
      );
      const newPairs = r.data.pairs;
      const more = r.data.more;
      const allPairs = [...(result.data as KeyValuePair[]), ...newPairs];
      setResult((prev) =>
        prev
          ? {
              ...prev,
              data: allPairs,
              more,
              entry: { ...prev.entry, resultCount: allPairs.length },
            }
          : prev,
      );
    } finally {
      setIsLoadingMore(false);
    }
  }, [result]);

  const loadFromHistory = (entry: QueryHistoryEntry) => {
    setTable(entry.table);
    setOperation(entry.operation);
    if (entry.params.key !== undefined) setKey(entry.params.key);
    if (entry.params.scanMode !== undefined) setScanMode(entry.params.scanMode);
    if (entry.params.prefix !== undefined) setPrefix(entry.params.prefix);
    if (entry.params.rangeStart !== undefined) setRangeStart(entry.params.rangeStart);
    if (entry.params.rangeEnd !== undefined) setRangeEnd(entry.params.rangeEnd);
    // Stored PUT entries have no value; never keep one from another key.
    if (entry.operation === 'PUT') setPutValue(entry.params.putValue ?? '');
  };

  const openKey = (t: string, k: string) => {
    setTable(t);
    setKey(k);
    if (!takesKey(operation)) setOperation('GET');
  };

  useEffect(() => saveHistory(history), [history]);

  useEffect(() => {
    if (table) saveString(TABLE_STORAGE_KEY, table);
  }, [table]);

  // Forget a remembered table that no longer exists.
  useEffect(() => {
    if (!tableFromStorage.current || !tables) return;
    tableFromStorage.current = false;
    if (!tables.some((t) => t.name === table)) {
      setTable('');
      saveString(TABLE_STORAGE_KEY, null);
    }
  }, [tables, table]);

  const onCollapsedChange = (c: boolean) => {
    setCollapsed(c);
    try {
      window.localStorage.setItem(DRAWER_STORAGE_KEY, String(c));
    } catch {
      // Storage may be unavailable.
    }
  };

  const nextSearch = useMemo<QuerySearch>(
    () => ({
      table: table || undefined,
      op: operation === 'GET' ? undefined : operation,
      key: takesKey(operation) && key ? key : undefined,
      scan: operation === 'SCAN' && scanMode !== 'prefix' ? scanMode : undefined,
      prefix: operation === 'SCAN' && scanMode === 'prefix' && prefix ? prefix : undefined,
      start: operation === 'SCAN' && scanMode === 'range' && rangeStart ? rangeStart : undefined,
      end: operation === 'SCAN' && scanMode === 'range' && rangeEnd ? rangeEnd : undefined,
      drawer: collapsed ? undefined : 'open',
      ...watchConfigToSearch(watchConfig),
    }),
    [table, operation, key, scanMode, prefix, rangeStart, rangeEnd, collapsed, watchConfig],
  );

  useEffect(() => {
    if (!sameSearch(nextSearch, search)) onSearchChange(nextSearch);
  }, [nextSearch, search, onSearchChange]);

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:h-[calc(100vh-8rem)]">
      <div className="w-full lg:w-[420px] shrink-0 lg:overflow-y-auto lg:rounded-xl">
        <QueryPanel
          table={table}
          onTableChange={setTable}
          operation={operation}
          onOperationChange={setOperation}
          queryKey={key}
          onKeyChange={setKey}
          scanMode={scanMode}
          onScanModeChange={setScanMode}
          prefix={prefix}
          onPrefixChange={setPrefix}
          rangeStart={rangeStart}
          onRangeStartChange={setRangeStart}
          rangeEnd={rangeEnd}
          onRangeEndChange={setRangeEnd}
          putValue={putValue}
          onPutValueChange={setPutValue}
          isLoading={isLoading}
          onExecute={executeQuery}
          history={history}
          onLoadFromHistory={loadFromHistory}
        />
      </div>
      <div className="w-full lg:flex-1 min-w-0 lg:h-full flex flex-col gap-4">
        <QueryResults
          result={result}
          isLoading={isLoading}
          isLoadingMore={isLoadingMore}
          onLoadMore={loadMore}
          onOpenKey={(k) => result && openKey(result.entry.table, k)}
        />
        <WatchDrawer
          config={watchConfig}
          onConfigChange={(patch) => setWatchConfig((c) => ({ ...c, ...patch }))}
          builderTable={table}
          collapsed={collapsed}
          onCollapsedChange={onCollapsedChange}
          autoStart={autoStart}
          onOpenKey={openKey}
        />
      </div>
    </div>
  );
};

const QueryPage: React.FC = () => {
  const search = useSearch({ from: '/query' });
  const navigate = useNavigate({ from: '/query' });
  const onSearchChange = useCallback(
    (next: QuerySearch) => navigate({ search: next, replace: true }),
    [navigate],
  );
  return <QueryWorkbench search={search} onSearchChange={onSearchChange} />;
};

export default QueryPage;
