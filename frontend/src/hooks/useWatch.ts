import { useCallback, useEffect, useRef, useState } from 'react';

import { watchUrl } from '@/api';
import type {
  WatchCanceledMessage,
  WatchEvent,
  WatchEventsMessage,
  WatchFailedMessage,
  WatchParams,
  WatchProgressMessage,
} from '@/types/index';

export type WatchStatus =
  'idle' | 'connecting' | 'live' | 'reconnecting' | 'stopped' | 'canceled' | 'error';

export interface WatchEntry extends WatchEvent {
  seq: number;
  receivedAt: number;
}

export const DEFAULT_MAX_EVENTS = 1000;

const parse = <T>(e: Event): T => JSON.parse((e as MessageEvent<string>).data) as T;

export const useWatch = (maxEvents: number = DEFAULT_MAX_EVENTS) => {
  const [status, setStatus] = useState<WatchStatus>('idle');
  const [events, setEvents] = useState<WatchEntry[]>([]);
  const [lastRevision, setLastRevision] = useState<number | null>(null);
  const [lastProgressAt, setLastProgressAt] = useState<number | null>(null);
  const [canceled, setCanceled] = useState<WatchCanceledMessage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPausedState] = useState(false);
  const [pending, setPending] = useState(0);

  const esRef = useRef<EventSource | null>(null);
  const bufferRef = useRef<WatchEntry[]>([]);
  const pausedRef = useRef(false);
  const pendingRef = useRef(0);
  const seqRef = useRef(0);

  const close = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
  }, []);

  const clear = useCallback(() => {
    bufferRef.current = [];
    pendingRef.current = 0;
    setEvents([]);
    setPending(0);
  }, []);

  const start = useCallback(
    (params: WatchParams, { keepEvents = false }: { keepEvents?: boolean } = {}) => {
      close();
      if (!keepEvents) {
        clear();
        setLastRevision(null);
        setLastProgressAt(null);
      }
      setCanceled(null);
      setError(null);
      setStatus('connecting');

      const es = new EventSource(watchUrl(params));
      esRef.current = es;
      const current = () => esRef.current === es;

      es.addEventListener('created', (e) => {
        if (!current()) return;
        if (e.lastEventId) setLastRevision(Number(e.lastEventId));
        setStatus('live');
      });
      es.addEventListener('events', (e) => {
        if (!current()) return;
        const msg = parse<WatchEventsMessage>(e);
        const receivedAt = Date.now();
        const entries = msg.events.map((ev) => ({ ...ev, seq: ++seqRef.current, receivedAt }));
        bufferRef.current = [...bufferRef.current, ...entries].slice(-maxEvents);
        if (pausedRef.current) {
          pendingRef.current = Math.min(pendingRef.current + entries.length, maxEvents);
          setPending(pendingRef.current);
        } else {
          setEvents(bufferRef.current);
        }
        setLastRevision(msg.revision);
        setStatus('live');
      });
      es.addEventListener('progress', (e) => {
        if (!current()) return;
        setLastRevision(parse<WatchProgressMessage>(e).revision);
        setLastProgressAt(Date.now());
        setStatus('live');
      });
      es.addEventListener('canceled', (e) => {
        if (!current()) return;
        close();
        setCanceled(parse<WatchCanceledMessage>(e));
        setStatus('canceled');
      });
      es.addEventListener('failed', (e) => {
        if (!current()) return;
        close();
        setError(parse<WatchFailedMessage>(e).message);
        setStatus('error');
      });
      es.onerror = () => {
        if (!current()) return;
        // EventSource retries by itself unless the response was not a stream.
        if (es.readyState === EventSource.CLOSED) {
          close();
          setError('Could not open the watch stream.');
          setStatus('error');
        } else {
          setStatus('reconnecting');
        }
      };
    },
    [clear, close, maxEvents],
  );

  const stop = useCallback(() => {
    close();
    setStatus((s) => (s === 'idle' ? s : 'stopped'));
  }, [close]);

  const setPaused = useCallback((p: boolean) => {
    pausedRef.current = p;
    setPausedState(p);
    if (!p) {
      pendingRef.current = 0;
      setPending(0);
      setEvents(bufferRef.current);
    }
  }, []);

  useEffect(() => close, [close]);

  return {
    status,
    events,
    lastRevision,
    lastProgressAt,
    canceled,
    error,
    paused,
    pending,
    start,
    stop,
    clear,
    setPaused,
  };
};
