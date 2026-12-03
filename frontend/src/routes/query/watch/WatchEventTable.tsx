import React, { useState } from 'react';

import { OperationBadge } from '../components/OperationBadge';

import type { WatchEntry } from '@/hooks/useWatch';
import {
  ExpandableRow,
  HeaderCell,
  KeyCell,
  TABLE_HEAD_ROW_CLS,
  ValueCell,
  ValueDiff,
  ValueViewer,
} from '@/shared';

const EventDetail: React.FC<{ ev: WatchEntry }> = ({ ev }) => {
  const prev = ev.prevKv?.value;
  return (
    <>
      {ev.type === 'PUT' && <ValueViewer value={ev.value ?? ''} />}
      {prev !== undefined && ev.type === 'PUT' && <ValueDiff prev={prev} next={ev.value ?? ''} />}
      {prev !== undefined && <ValueViewer value={prev} label="Previous value" />}
      {ev.type === 'DELETE' && prev === undefined && (
        <p className="text-xs text-slate-500">Key deleted at revision {ev.modRevision}.</p>
      )}
    </>
  );
};

interface WatchEventTableProps {
  events: WatchEntry[];
  showPrev: boolean;
  onOpenKey?: (key: string) => void;
}

const WatchEventTable: React.FC<WatchEventTableProps> = ({ events, showPrev, onOpenKey }) => {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const toggle = (seq: number) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (!next.delete(seq)) next.add(seq);
      return next;
    });
  const rows = [...events].reverse();

  return (
    <table className="w-full table-fixed">
      <thead>
        <tr className={TABLE_HEAD_ROW_CLS}>
          <th className="w-8 px-2 py-2" />
          <HeaderCell className="w-20">Rev</HeaderCell>
          <HeaderCell className="w-24">Time</HeaderCell>
          <HeaderCell className="w-20">Type</HeaderCell>
          <HeaderCell className="w-1/4">Key</HeaderCell>
          <HeaderCell>Value</HeaderCell>
          {showPrev && <HeaderCell>Previous value</HeaderCell>}
        </tr>
      </thead>
      <tbody>
        {rows.map((ev) => (
          <ExpandableRow
            key={ev.seq}
            expanded={expanded.has(ev.seq)}
            onToggle={() => toggle(ev.seq)}
            colSpan={showPrev ? 7 : 6}
            detail={<EventDetail ev={ev} />}
          >
            <td className="px-3 py-2 text-xs font-mono text-slate-400">{ev.modRevision}</td>
            <td className="px-3 py-2 text-xs font-mono text-slate-500">
              {new Date(ev.receivedAt).toLocaleTimeString()}
            </td>
            <td className="px-3 py-2">
              <OperationBadge op={ev.type} size="xs" />
            </td>
            <KeyCell value={ev.key} onOpen={onOpenKey} />
            <ValueCell value={ev.value} />
            {showPrev && <ValueCell value={ev.prevKv?.value} muted copyLabel="previous value" />}
          </ExpandableRow>
        ))}
      </tbody>
    </table>
  );
};

export default WatchEventTable;
