import { clsx } from 'clsx';
import React, { useMemo } from 'react';

import { valueDiff } from '@/utils/lineDiff';

const LINE_CLS = {
  same: 'text-slate-400',
  add: 'bg-green-500/10 text-green-300',
  del: 'bg-red-500/10 text-red-300',
};
const MARK = { same: ' ', add: '+', del: '-' };

export const ValueDiff: React.FC<{ prev: string; next: string }> = ({ prev, next }) => {
  const { json, lines } = useMemo(() => valueDiff(prev, next), [prev, next]);

  return (
    <div className="space-y-2 min-w-0">
      <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">
        Diff from previous · {json ? 'JSON' : 'Text'}
      </span>
      {lines ? (
        <pre
          className="text-xs font-mono rounded-lg border border-slate-700 bg-slate-950/60 py-2 overflow-auto max-h-80"
          data-testid="value-diff"
        >
          {lines.map((l, i) => (
            <div key={i} className={clsx('px-3 whitespace-pre', LINE_CLS[l.type])}>
              <span className="select-none opacity-60 mr-2">{MARK[l.type]}</span>
              {l.text}
            </div>
          ))}
        </pre>
      ) : (
        <p className="text-xs text-slate-500">Values are too large to diff.</p>
      )}
    </div>
  );
};
