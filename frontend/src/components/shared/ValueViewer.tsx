import React from 'react';

import { CodeHighlighter } from './CodeHighlighter';
import { useContentViewer } from './useContentViewer';
import { ViewModeButtons } from './ViewModeButtons';

interface ValueViewerProps {
  value: string;
  label?: string;
  density?: 'compact' | 'comfortable';
}

export const ValueViewer: React.FC<ValueViewerProps> = ({
  value,
  label = 'Value',
  density = 'compact',
}) => {
  const {
    viewMode,
    setViewMode,
    contentValidation,
    contentTypeLabel,
    formattedContent,
    shouldUseSyntaxHighlighter,
  } = useContentViewer({ content: value, autoDetect: true });

  return (
    <div className="space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">
          {label} · {contentTypeLabel} · {value.length} chars
        </span>
        <ViewModeButtons
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          contentValidation={contentValidation}
        />
      </div>
      <CodeHighlighter
        content={shouldUseSyntaxHighlighter ? formattedContent : value}
        language={shouldUseSyntaxHighlighter ? viewMode : 'text'}
        density={density}
        showCopyButton
      />
    </div>
  );
};
