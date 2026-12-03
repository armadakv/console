import type { QuerySearch } from '../search';

import type { WatchMode, WatchParams } from '@/types/index';

export interface WatchConfig {
  // Undefined follows the query builder's table.
  table?: string;
  mode: WatchMode;
  key: string;
  prefix: string;
  start: string;
  end: string;
  rev: string;
  prevKv: boolean;
  noPut: boolean;
  noDelete: boolean;
}

export const DEFAULT_WATCH_CONFIG: WatchConfig = {
  mode: 'prefix',
  key: '',
  prefix: '',
  start: '',
  end: '',
  rev: '',
  prevKv: false,
  noPut: false,
  noDelete: false,
};

export const validateWatch = (table: string, c: WatchConfig): string | null => {
  if (!table) return 'Select a table to watch';
  if (c.mode === 'key' && !c.key) return 'Enter a key to watch';
  if (c.mode === 'range' && (!c.start || !c.end)) return 'Enter both range bounds';
  if (c.rev && !/^\d+$/.test(c.rev)) return 'Start revision must be a non-negative integer';
  if (c.noPut && c.noDelete) return 'Hiding both PUT and DELETE leaves nothing to watch';
  return null;
};

export const toWatchParams = (table: string, c: WatchConfig): WatchParams => ({
  table,
  mode: c.mode,
  key: c.key,
  prefix: c.prefix,
  start: c.start,
  end: c.end,
  rev: c.rev ? Number(c.rev) : undefined,
  prevKv: c.prevKv,
  noPut: c.noPut,
  noDelete: c.noDelete,
});

export const watchConfigFromSearch = (s: QuerySearch): WatchConfig => ({
  table: s.wtable,
  mode: s.wmode ?? DEFAULT_WATCH_CONFIG.mode,
  key: s.wkey ?? '',
  prefix: s.wprefix ?? '',
  start: s.wstart ?? '',
  end: s.wend ?? '',
  rev: s.wrev ? String(s.wrev) : '',
  prevKv: !!s.wprev,
  noPut: !!s.wnoput,
  noDelete: !!s.wnodelete,
});

const nonEmpty = (v: string) => v || undefined;

export const watchConfigToSearch = (c: WatchConfig): QuerySearch => ({
  wtable: c.table,
  wmode: c.mode === DEFAULT_WATCH_CONFIG.mode ? undefined : c.mode,
  wkey: c.mode === 'key' ? nonEmpty(c.key) : undefined,
  wprefix: c.mode === 'prefix' ? nonEmpty(c.prefix) : undefined,
  wstart: c.mode === 'range' ? nonEmpty(c.start) : undefined,
  wend: c.mode === 'range' ? nonEmpty(c.end) : undefined,
  wrev: /^\d+$/.test(c.rev) && Number(c.rev) > 0 ? Number(c.rev) : undefined,
  wprev: c.prevKv || undefined,
  wnoput: c.noPut || undefined,
  wnodelete: c.noDelete || undefined,
});

export const describeWatch = (table: string, c: WatchConfig): string => {
  const sel =
    c.mode === 'key'
      ? `"${c.key}"`
      : c.mode === 'prefix'
        ? `prefix:${c.prefix ? `"${c.prefix}"` : '*'}`
        : c.mode === 'range'
          ? `"${c.start}" → "${c.end}"`
          : 'all keys';
  return `${table} ${sel}${c.rev ? ` @${c.rev}` : ''}`;
};
