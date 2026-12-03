import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Pause,
  Play,
  Radio,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import {
  DEFAULT_WATCH_CONFIG,
  describeWatch,
  toWatchParams,
  validateWatch,
  type WatchConfig,
} from './watchConfig';
import WatchEventTable from './WatchEventTable';

import { DEFAULT_MAX_EVENTS, useWatch, type WatchStatus } from '@/hooks/useWatch';
import {
  CopyButton,
  Panel,
  PanelHeader,
  SegmentedControl,
  TableSelect,
  Toggle,
  ToolbarButton,
  ToolbarSpacer,
} from '@/shared';
import type { WatchMode, WatchParams } from '@/types/index';
import { loadJSON, saveJSON } from '@/utils/storage';

const STATUS_META: Record<WatchStatus, { label: string; dot: string }> = {
  idle: { label: 'Idle', dot: 'bg-slate-500' },
  connecting: { label: 'Connecting', dot: 'bg-amber-400 animate-pulse' },
  live: { label: 'Live', dot: 'bg-green-500 animate-pulse' },
  reconnecting: { label: 'Reconnecting', dot: 'bg-amber-400 animate-pulse' },
  stopped: { label: 'Stopped', dot: 'bg-slate-500' },
  canceled: { label: 'Canceled', dot: 'bg-orange-500' },
  error: { label: 'Error', dot: 'bg-red-500' },
};

const MODES: readonly WatchMode[] = ['key', 'prefix', 'range', 'all'];
const HISTORY_LIMIT = 10;
const STORAGE_KEY = 'armada.watchDrawer.height';
const HISTORY_STORAGE_KEY = 'armada.watchDrawer.history';
const DEFAULT_HEIGHT = 320;
const MIN_HEIGHT = 160;

const clampHeight = (h: number) =>
  Math.round(Math.min(Math.max(h, MIN_HEIGHT), Math.max(MIN_HEIGHT, window.innerHeight * 0.6)));

const loadHeight = () => {
  try {
    const v = Number(window.localStorage.getItem(STORAGE_KEY));
    return v > 0 ? clampHeight(v) : DEFAULT_HEIGHT;
  } catch {
    return DEFAULT_HEIGHT;
  }
};

const saveHeight = (h: number) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(h));
  } catch {
    // Storage may be unavailable.
  }
};

const CompactInput: React.FC<React.ComponentProps<'input'>> = ({ className = '', ...props }) => (
  <input
    className={`rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:opacity-50 ${className}`}
    {...props}
  />
);

interface HistoryEntry {
  id: string;
  table: string;
  config: WatchConfig;
}

const isHistory = (v: unknown): v is HistoryEntry[] =>
  Array.isArray(v) &&
  v.every(
    (e) =>
      e &&
      typeof e === 'object' &&
      typeof e.id === 'string' &&
      typeof e.table === 'string' &&
      e.config &&
      typeof e.config === 'object',
  );

interface WatchDrawerProps {
  config: WatchConfig;
  onConfigChange: (patch: Partial<WatchConfig>) => void;
  builderTable: string;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  autoStart?: boolean;
  onOpenKey: (table: string, key: string) => void;
}

const WatchDrawer: React.FC<WatchDrawerProps> = ({
  config,
  onConfigChange,
  builderTable,
  collapsed,
  onCollapsedChange,
  autoStart,
  onOpenKey,
}) => {
  const watch = useWatch(DEFAULT_MAX_EVENTS);
  const [height, setHeight] = useState(loadHeight);
  const [running, setRunning] = useState<WatchParams | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>(() =>
    loadJSON(HISTORY_STORAGE_KEY, [], isHistory).slice(0, HISTORY_LIMIT),
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [seenSeq, setSeenSeq] = useState(0);

  const table = config.table ?? builderTable;
  const active =
    watch.status === 'connecting' || watch.status === 'live' || watch.status === 'reconnecting';
  const invalid = validateWatch(table, config);
  const meta = STATUS_META[watch.status];
  const lastSeq = watch.events.length ? watch.events[watch.events.length - 1].seq : 0;
  const unseen = collapsed
    ? watch.events.filter((e) => e.seq > seenSeq).length + watch.pending
    : watch.pending;

  useEffect(() => saveHeight(height), [height]);
  useEffect(() => saveJSON(HISTORY_STORAGE_KEY, history), [history]);

  useEffect(() => {
    if (!collapsed) setSeenSeq(lastSeq);
  }, [collapsed, lastSeq]);

  const run = (p: WatchParams, keepEvents = false) => {
    setRunning(p);
    watch.start(p, { keepEvents });
  };

  const start = () => {
    if (invalid) return;
    run(toWatchParams(table, config));
    setHistory((h) => {
      const key = JSON.stringify([table, { ...config, table: undefined }]);
      const rest = h.filter(
        (e) => JSON.stringify([e.table, { ...e.config, table: undefined }]) !== key,
      );
      return [{ id: key, table, config }, ...rest].slice(0, HISTORY_LIMIT);
    });
  };

  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (autoStart) startRef.current();
  }, [autoStart]);

  const retry = () => {
    if (!running) return;
    const rev = watch.lastRevision !== null ? watch.lastRevision + 1 : running.rev;
    run({ ...running, rev }, true);
  };

  const onResizeStart = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const move = (ev: PointerEvent) => setHeight(clampHeight(startH + startY - ev.clientY));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onResizeKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowUp') setHeight((h) => clampHeight(h + 24));
    if (e.key === 'ArrowDown') setHeight((h) => clampHeight(h - 24));
  };

  const allJson = useMemo(
    () =>
      JSON.stringify(
        watch.events.map((ev) => ({
          type: ev.type,
          key: ev.key,
          value: ev.value,
          prevKv: ev.prevKv,
          createRevision: ev.createRevision,
          modRevision: ev.modRevision,
          receivedAt: new Date(ev.receivedAt).toISOString(),
        })),
        null,
        2,
      ),
    [watch.events],
  );

  return (
    <Panel className="shrink-0 relative">
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize watch drawer"
          tabIndex={0}
          onPointerDown={onResizeStart}
          onKeyDown={onResizeKey}
          className="h-1.5 cursor-row-resize bg-slate-800/60 hover:bg-blue-500/40 focus:bg-blue-500/40 focus:outline-none shrink-0"
        />
      )}
      <PanelHeader
        icon={<Radio />}
        title="Watch"
        onClick={collapsed ? () => onCollapsedChange(false) : undefined}
        className={collapsed ? 'hover:bg-slate-800 transition-colors' : undefined}
      >
        <span className="flex items-center gap-1.5 font-medium text-slate-200" role="status">
          <span className={`w-2 h-2 rounded-full ${meta.dot}`} />
          {meta.label}
        </span>
        <span className="text-slate-400">
          Rev{' '}
          <span className="font-mono text-slate-200" data-testid="watch-revision">
            {watch.lastRevision ?? '—'}
          </span>
        </span>
        {watch.lastProgressAt && (
          <span className="text-slate-500 hidden sm:inline">
            progress {new Date(watch.lastProgressAt).toLocaleTimeString()}
          </span>
        )}
        <span className="text-slate-500">
          {watch.events.length} {watch.events.length === 1 ? 'event' : 'events'}
        </span>
        {unseen > 0 && (
          <span
            className="px-1.5 py-px rounded-full bg-blue-500/20 text-blue-300 font-medium"
            data-testid="watch-unseen"
          >
            {unseen} new
          </span>
        )}
        <ToolbarSpacer />
        {!collapsed && (
          <>
            <ToolbarButton onClick={() => watch.setPaused(!watch.paused)}>
              {watch.paused ? <Play /> : <Pause />}
              {watch.paused ? 'Resume' : 'Pause'}
            </ToolbarButton>
            <ToolbarButton onClick={watch.clear} disabled={watch.events.length === 0}>
              <Trash2 />
              Clear
            </ToolbarButton>
            {watch.events.length > 0 && (
              <CopyButton text={allJson} variant="button" label="Copy all as JSON" size="sm" />
            )}
          </>
        )}
        <ToolbarButton
          onClick={() => onCollapsedChange(!collapsed)}
          aria-label={collapsed ? 'Expand watch drawer' : 'Collapse watch drawer'}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronUp /> : <ChevronDown />}
        </ToolbarButton>
      </PanelHeader>

      {!collapsed && (
        <div className="flex flex-col min-h-0" style={{ height }}>
          <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-slate-800 text-xs">
            <TableSelect
              id="watch-table"
              label="Watch table"
              size="xs"
              value={table}
              onChange={(t) => onConfigChange({ table: t })}
              disabled={active}
              className="w-40"
            />
            <SegmentedControl
              label="Watch keys"
              size="xs"
              options={MODES}
              value={config.mode}
              onChange={(mode) => onConfigChange({ mode })}
              disabled={active}
            />
            {config.mode === 'key' && (
              <CompactInput
                aria-label="Watch key"
                placeholder="key"
                value={config.key}
                onChange={(e) => onConfigChange({ key: e.target.value })}
                disabled={active}
                className="w-40"
              />
            )}
            {config.mode === 'prefix' && (
              <CompactInput
                aria-label="Watch prefix"
                placeholder="prefix (empty = all)"
                value={config.prefix}
                onChange={(e) => onConfigChange({ prefix: e.target.value })}
                disabled={active}
                className="w-40"
              />
            )}
            {config.mode === 'range' && (
              <>
                <CompactInput
                  aria-label="Watch range start"
                  placeholder="start (incl.)"
                  value={config.start}
                  onChange={(e) => onConfigChange({ start: e.target.value })}
                  disabled={active}
                  className="w-28"
                />
                <CompactInput
                  aria-label="Watch range end"
                  placeholder="end (excl.)"
                  value={config.end}
                  onChange={(e) => onConfigChange({ end: e.target.value })}
                  disabled={active}
                  className="w-28"
                />
              </>
            )}
            <CompactInput
              aria-label="Start revision"
              placeholder="rev (now)"
              inputMode="numeric"
              value={config.rev}
              onChange={(e) => onConfigChange({ rev: e.target.value.trim() })}
              disabled={active}
              className="w-24"
            />
            <Toggle
              label="Prev value"
              checked={config.prevKv}
              onChange={(prevKv) => onConfigChange({ prevKv })}
              disabled={active}
            />
            <Toggle
              label="No PUT"
              checked={config.noPut}
              onChange={(noPut) => onConfigChange({ noPut })}
              disabled={active}
            />
            <Toggle
              label="No DELETE"
              checked={config.noDelete}
              onChange={(noDelete) => onConfigChange({ noDelete })}
              disabled={active}
            />
            <ToolbarSpacer />
            {!active && invalid && <span className="text-slate-500">{invalid}</span>}
            {history.length > 0 && (
              <div className="relative">
                <ToolbarButton
                  onClick={() => setHistoryOpen(!historyOpen)}
                  active={historyOpen}
                  disabled={active}
                  aria-expanded={historyOpen}
                >
                  <Clock />
                  History
                </ToolbarButton>
                {historyOpen && !active && (
                  <ul className="absolute right-0 bottom-full mb-1 z-20 w-72 max-h-56 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 shadow-lg py-1">
                    {history.map((h) => (
                      <li key={h.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onConfigChange({
                              ...DEFAULT_WATCH_CONFIG,
                              ...h.config,
                              table: h.table,
                            });
                            setHistoryOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 truncate"
                        >
                          {describeWatch(h.table, h.config)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {active ? (
              <ToolbarButton onClick={watch.stop} variant="danger">
                <Square />
                Stop
              </ToolbarButton>
            ) : (
              <ToolbarButton onClick={start} disabled={!!invalid} variant="primary">
                <Play />
                Start
              </ToolbarButton>
            )}
          </div>

          {watch.canceled && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-orange-900/40 bg-orange-950/30 text-xs text-orange-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="flex-1 min-w-0">
                {watch.canceled.compactRevision
                  ? `The requested history was compacted; the first available revision is ${watch.canceled.compactRevision}.`
                  : 'The server canceled the watch.'}
                {watch.canceled.reason && (
                  <span className="text-orange-400/80"> ({watch.canceled.reason})</span>
                )}
              </span>
              <ToolbarButton onClick={() => running && run({ ...running, rev: undefined })}>
                Restart from now
              </ToolbarButton>
              {!!watch.canceled.compactRevision && (
                <ToolbarButton
                  onClick={() =>
                    running && run({ ...running, rev: watch.canceled!.compactRevision })
                  }
                >
                  Replay from {watch.canceled.compactRevision}
                </ToolbarButton>
              )}
            </div>
          )}

          {watch.error && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-red-900/40 bg-red-950/30 text-xs text-red-300"
            >
              <XCircle className="w-4 h-4 shrink-0" />
              <span className="flex-1 min-w-0">{watch.error}</span>
              <ToolbarButton onClick={retry}>Retry</ToolbarButton>
            </div>
          )}

          <div className="flex-1 overflow-auto min-h-0">
            {watch.events.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">
                {watch.status === 'idle'
                  ? 'Pick keys to watch and press Start. The watch keeps running while you query.'
                  : watch.paused && watch.pending > 0
                    ? 'Paused — resume to show buffered events.'
                    : 'No events yet.'}
              </div>
            ) : (
              <WatchEventTable
                events={watch.events}
                showPrev={!!running?.prevKv}
                onOpenKey={(key) => running && onOpenKey(running.table, key)}
              />
            )}
          </div>
        </div>
      )}
    </Panel>
  );
};

export default WatchDrawer;
