import { ChevronDown, ChevronRight } from 'lucide-react';
import React from 'react';

import { CopyButton } from './CopyButton';

export const VALUE_PREVIEW_LENGTH = 120;

export const previewValue = (v?: string) =>
  v === undefined
    ? ''
    : v.length > VALUE_PREVIEW_LENGTH
      ? v.substring(0, VALUE_PREVIEW_LENGTH) + '…'
      : v;

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

interface ExpandableRowProps {
  expanded: boolean;
  onToggle: () => void;
  colSpan: number;
  detail: React.ReactNode;
  children: React.ReactNode;
}

// Table row that toggles a full-width detail row below it.
export const ExpandableRow: React.FC<ExpandableRowProps> = ({
  expanded,
  onToggle,
  colSpan,
  detail,
  children,
}) => (
  <>
    <tr
      className="border-t border-slate-800 hover:bg-slate-800/40 cursor-pointer transition-colors"
      onClick={onToggle}
    >
      <td className="px-2 py-2 align-middle w-8 text-slate-500">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse row' : 'Expand row'}
          onClick={(e) => {
            stop(e);
            onToggle();
          }}
          className="flex rounded hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </button>
      </td>
      {children}
    </tr>
    {expanded && (
      <tr className="border-t border-slate-700/50 bg-slate-800/20">
        <td colSpan={colSpan} className="px-4 py-3 max-w-0">
          <div className="overflow-x-auto space-y-4">{detail}</div>
        </td>
      </tr>
    )}
  </>
);

interface KeyCellProps {
  value: string;
  onOpen?: (key: string) => void;
  className?: string;
}

export const KeyCell: React.FC<KeyCellProps> = ({ value, onOpen, className = '' }) => (
  <td className={`px-3 py-2 align-middle max-w-0 ${className}`}>
    <div className="flex items-center gap-1.5 min-w-0">
      {onOpen ? (
        <button
          type="button"
          onClick={(e) => {
            stop(e);
            onOpen(value);
          }}
          title="Open in query builder"
          className="text-xs font-mono text-slate-200 truncate hover:text-blue-300 hover:underline text-left"
        >
          {value}
        </button>
      ) : (
        <code className="text-xs font-mono text-slate-200 truncate" title={value}>
          {value}
        </code>
      )}
      <span onClick={stop} className="shrink-0">
        <CopyButton text={value} variant="icon" size="sm" label="key" />
      </span>
    </div>
  </td>
);

interface ValueCellProps {
  value?: string;
  muted?: boolean;
  copyLabel?: string;
}

export const ValueCell: React.FC<ValueCellProps> = ({ value, muted, copyLabel = 'value' }) => (
  <td className="px-3 py-2 align-middle max-w-0">
    <div className="flex items-center gap-1.5 min-w-0">
      <code
        className={`text-xs font-mono block truncate flex-1 ${muted ? 'text-slate-500' : 'text-slate-400'}`}
        title={value}
      >
        {previewValue(value)}
      </code>
      {value !== undefined && (
        <span onClick={stop} className="shrink-0">
          <CopyButton text={value} variant="icon" size="sm" label={copyLabel} />
        </span>
      )}
    </div>
  </td>
);

export const HeaderCell: React.FC<{ className?: string; children?: React.ReactNode }> = ({
  className = '',
  children,
}) => (
  <th
    className={`px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wide ${className}`}
  >
    {children}
  </th>
);

export const TABLE_HEAD_ROW_CLS = 'bg-slate-900 sticky top-0 z-10 shadow-[0_1px_0_0_rgb(30_41_59)]';
