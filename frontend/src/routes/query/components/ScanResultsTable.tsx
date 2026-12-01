import React, { useState } from 'react';

import {
  CopyButton,
  ExpandableRow,
  HeaderCell,
  KeyCell,
  Spinner,
  TABLE_HEAD_ROW_CLS,
  ToolbarButton,
  ToolbarSpacer,
  ValueCell,
  ValueViewer,
} from '@/shared';
import type { KeyValuePair } from '@/types/index';

interface ScanResultsTableProps {
  pairs?: KeyValuePair[];
  more?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  onOpenKey?: (key: string) => void;
}

const ScanResultsTable: React.FC<ScanResultsTableProps> = ({
  pairs,
  more,
  isLoadingMore,
  onLoadMore,
  onOpenKey,
}) => {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  if (!pairs || pairs.length === 0) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-slate-400">No keys found matching the query.</p>
        <p className="text-xs text-slate-500 mt-1">
          Try a different prefix, range, or leave the prefix empty to scan all keys.
        </p>
      </div>
    );
  }

  const toggle = (key: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const copyAllJson = JSON.stringify(
    Object.fromEntries(pairs.map((p) => [p.key, p.value])),
    null,
    2,
  );

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-slate-800 text-xs shrink-0">
        <span className="text-slate-400">
          {pairs.length} {pairs.length === 1 ? 'key' : 'keys'} · click a row to expand
        </span>
        {more && (
          <span className="px-1.5 py-px rounded bg-amber-500/15 text-amber-400 font-medium">
            more results available
          </span>
        )}
        <ToolbarSpacer />
        <CopyButton text={copyAllJson} variant="button" label="Copy all as JSON" size="sm" />
      </div>
      <div className="flex-1 overflow-auto min-h-0">
        <table className="w-full table-fixed">
          <thead>
            <tr className={TABLE_HEAD_ROW_CLS}>
              <th className="w-8 px-2 py-2" />
              <HeaderCell className="w-20">Rev</HeaderCell>
              <HeaderCell className="w-20">Created</HeaderCell>
              <HeaderCell className="w-2/5">Key</HeaderCell>
              <HeaderCell>Value</HeaderCell>
            </tr>
          </thead>
          <tbody>
            {pairs.map((pair) => (
              <ExpandableRow
                key={pair.key}
                expanded={expanded.has(pair.key)}
                onToggle={() => toggle(pair.key)}
                colSpan={5}
                detail={<ValueViewer value={pair.value} />}
              >
                <td className="px-3 py-2 text-xs font-mono text-slate-400">{pair.modRevision}</td>
                <td className="px-3 py-2 text-xs font-mono text-slate-500">
                  {pair.createRevision}
                </td>
                <KeyCell value={pair.key} onOpen={onOpenKey} />
                <ValueCell value={pair.value} />
              </ExpandableRow>
            ))}
          </tbody>
        </table>
        {more && (
          <div className="flex items-center justify-center px-4 py-3 border-t border-slate-800">
            <ToolbarButton onClick={onLoadMore} disabled={isLoadingMore}>
              {isLoadingMore && <Spinner />}
              {isLoadingMore ? 'Loading…' : 'Load more'}
            </ToolbarButton>
          </div>
        )}
      </div>
    </div>
  );
};

export default ScanResultsTable;
