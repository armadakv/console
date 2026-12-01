import type { Operation, ScanMode } from './QueryPage';

import type { WatchMode } from '@/types/index';

export interface QuerySearch {
  table?: string;
  op?: Operation;
  key?: string;
  scan?: ScanMode;
  prefix?: string;
  start?: string;
  end?: string;
  drawer?: 'open' | 'closed';
  wtable?: string;
  wmode?: WatchMode;
  wkey?: string;
  wprefix?: string;
  wstart?: string;
  wend?: string;
  wrev?: number;
  wprev?: boolean;
  wnoput?: boolean;
  wnodelete?: boolean;
  // Set only by the /watch redirect; starts the watch once on load.
  wlive?: boolean;
}

const OPERATIONS: readonly Operation[] = ['GET', 'SCAN', 'PUT', 'DELETE'];
const SCAN_MODES: readonly ScanMode[] = ['prefix', 'range'];
const WATCH_MODES: readonly WatchMode[] = ['key', 'prefix', 'range', 'all'];

// The router parses JSON-looking values, so "123" may arrive as a number.
const str = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : String(v));
const bool = (v: unknown) =>
  v === true || v === 'true' || v === 1 || v === '1' ? true : undefined;
const oneOf = <T extends string>(v: unknown, opts: readonly T[]) =>
  opts.includes(v as T) ? (v as T) : undefined;
const revision = (v: unknown) => {
  const n = Number(v);
  return v !== '' && Number.isInteger(n) && n > 0 ? n : undefined;
};

const compact = (s: QuerySearch): QuerySearch =>
  Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as QuerySearch;

export const validateQuerySearch = (raw: Record<string, unknown>): QuerySearch =>
  compact({
    table: str(raw.table),
    op: oneOf(raw.op, OPERATIONS),
    key: str(raw.key),
    scan: oneOf(raw.scan, SCAN_MODES),
    prefix: str(raw.prefix),
    start: str(raw.start),
    end: str(raw.end),
    drawer: oneOf(raw.drawer, ['open', 'closed'] as const),
    wtable: str(raw.wtable),
    wmode: oneOf(raw.wmode, WATCH_MODES),
    wkey: str(raw.wkey),
    wprefix: str(raw.wprefix),
    wstart: str(raw.wstart),
    wend: str(raw.wend),
    wrev: revision(raw.wrev),
    wprev: bool(raw.wprev),
    wnoput: bool(raw.wnoput),
    wnodelete: bool(raw.wnodelete),
    wlive: bool(raw.wlive),
  });

export const watchRedirectSearch = (s: QuerySearch): QuerySearch =>
  compact({ ...s, drawer: 'open', wlive: s.wtable || s.table ? true : undefined });

export const sameSearch = (a: QuerySearch, b: QuerySearch) => {
  const ea = Object.entries(compact(a));
  const cb = compact(b) as Record<string, unknown>;
  return ea.length === Object.keys(cb).length && ea.every(([k, v]) => cb[k] === v);
};
