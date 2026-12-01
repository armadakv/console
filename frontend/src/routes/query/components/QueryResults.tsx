import { AlertTriangle, CheckCircle, Search, Table2, XCircle } from 'lucide-react';
import React from 'react';

import type { QueryResultState } from '../QueryPage';

import { OperationBadge } from './OperationBadge';
import ScanResultsTable from './ScanResultsTable';

import { CodeHighlighter, Panel, PanelHeader, Spinner, ToolbarSpacer, ValueViewer } from '@/shared';
import type { KeyValuePair } from '@/types/index';

const LatencyBadge: React.FC<{ ms: number }> = ({ ms }) => {
  let colorCls: string;
  let label: string;
  if (ms < 1) {
    colorCls = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
    label = `${ms.toFixed(3)}ms`;
  } else if (ms < 5) {
    colorCls = 'text-green-400 bg-green-500/10 border-green-500/30';
    label = `${ms.toFixed(2)}ms`;
  } else if (ms < 50) {
    colorCls = 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30';
    label = `${ms.toFixed(1)}ms`;
  } else {
    colorCls = 'text-orange-400 bg-orange-500/10 border-orange-500/30';
    label = `${Math.round(ms)}ms`;
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-mono font-medium ${colorCls}`}
      title="Server-side gRPC query duration"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80 shrink-0" />
      {label}
    </span>
  );
};

const ResultSummary: React.FC<{ result: QueryResultState }> = ({ result }) => {
  const { entry } = result;
  return (
    <>
      {entry.status === 'success' ? (
        <CheckCircle className="w-3.5 h-3.5 text-green-500 shrink-0" />
      ) : (
        <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
      )}
      <OperationBadge op={entry.operation} size="xs" />
      <span className="text-slate-400">{entry.table}</span>
      <LatencyBadge ms={entry.duration} />
      {entry.revision !== undefined && (
        <span
          className="text-slate-400"
          title={
            entry.operation === 'PUT' || entry.operation === 'DELETE'
              ? 'Table revision of this write'
              : 'Table revision the read was served at'
          }
        >
          Rev{' '}
          <span className="font-mono text-slate-200" data-testid="result-revision">
            {entry.revision}
          </span>
        </span>
      )}
      {entry.resultCount !== undefined && (
        <span className="text-slate-400">
          {entry.resultCount} {entry.resultCount === 1 ? 'result' : 'results'}
        </span>
      )}
      <ToolbarSpacer />
      <span className="text-[10px] text-slate-500">{entry.timestamp.toLocaleTimeString()}</span>
    </>
  );
};

const GetResult: React.FC<{ data: KeyValuePair }> = ({ data }) => (
  <div className="p-4 space-y-4">
    <div>
      <div className="flex items-center justify-between gap-2 mb-2 text-[10px] font-medium text-slate-500 uppercase tracking-wide">
        <span>Key · {data.key.length} chars</span>
        {data.modRevision !== undefined && (
          <span data-testid="key-revisions">
            Created <span className="font-mono text-slate-300">{data.createRevision}</span> ·
            Modified <span className="font-mono text-slate-300">{data.modRevision}</span>
          </span>
        )}
      </div>
      <CodeHighlighter
        content={data.key}
        language="text"
        density="comfortable"
        showCopyButton
        copyLabel="key"
      />
    </div>
    <ValueViewer value={data.value} density="comfortable" />
  </div>
);

const MutationSuccess: React.FC<{
  operation: 'PUT' | 'DELETE';
  keyName: string;
  revision?: number;
}> = ({ operation, keyName, revision }) => (
  <div className="p-8 flex flex-col items-center gap-3 text-center">
    <div className="w-12 h-12 rounded-full bg-green-500/10 border border-green-500/30 flex items-center justify-center">
      <CheckCircle className="w-6 h-6 text-green-500" />
    </div>
    <div>
      <p className="text-slate-200 font-medium">
        {operation === 'PUT' ? 'Key written successfully' : 'Key deleted successfully'}
      </p>
      {keyName && <p className="text-sm text-slate-400 mt-1 font-mono">"{keyName}"</p>}
      {revision !== undefined && (
        <p className="text-xs text-slate-500 mt-1">
          at revision <span className="font-mono text-slate-300">{revision}</span>
        </p>
      )}
    </div>
  </div>
);

const ErrorDisplay: React.FC<{ error: string }> = ({ error }) => (
  <div className="p-4">
    <div className="flex items-start gap-3 rounded-lg bg-red-950/30 border border-red-900/40 px-4 py-3">
      <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p className="text-sm font-medium text-red-300">Query failed</p>
        <p className="text-xs text-red-400 mt-1 font-mono break-all">{error}</p>
      </div>
    </div>
  </div>
);

interface QueryResultsProps {
  result: QueryResultState | null;
  isLoading: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  onOpenKey?: (key: string) => void;
}

const QueryResults: React.FC<QueryResultsProps> = ({
  result,
  isLoading,
  isLoadingMore,
  onLoadMore,
  onOpenKey,
}) => {
  const ok = result?.entry.status === 'success';
  const op = result?.entry.operation;

  return (
    <Panel className="flex-1 min-h-[300px] lg:min-h-[200px]">
      <PanelHeader icon={<Table2 />} title="Results">
        {!isLoading && result && <ResultSummary result={result} />}
      </PanelHeader>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {isLoading && (
          <div className="flex-1 flex items-center justify-center p-12 gap-3 text-blue-400">
            <Spinner className="h-5 w-5" />
            <span className="text-sm text-slate-400">Executing query…</span>
          </div>
        )}

        {!isLoading && !result && (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center gap-4">
            <div className="w-14 h-14 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center">
              <Search className="w-7 h-7 text-slate-500" />
            </div>
            <div>
              <p className="text-slate-200 font-medium">Run a query to see results</p>
              <p className="text-sm text-slate-500 mt-1">
                Select a table, choose an operation, fill in the parameters, and click Execute.
              </p>
              <p className="text-xs text-slate-600 mt-2 font-mono">Ctrl+↵ · ⌘↵ to execute</p>
            </div>
          </div>
        )}

        {!isLoading && result && !ok && result.entry.error && (
          <div className="flex-1 overflow-auto">
            <ErrorDisplay error={result.entry.error} />
          </div>
        )}

        {!isLoading &&
          result &&
          ok &&
          op === 'GET' &&
          (result.data === null ? (
            <div className="flex-1 flex items-center justify-center p-12 gap-3">
              <AlertTriangle className="w-5 h-5 text-yellow-400" />
              <span className="text-sm text-slate-400">Key not found</span>
            </div>
          ) : (
            <div className="flex-1 overflow-auto">
              <GetResult data={result.data as KeyValuePair} />
            </div>
          ))}

        {!isLoading && result && ok && op === 'SCAN' && (
          <ScanResultsTable
            pairs={result.data as KeyValuePair[] | undefined}
            more={result.more}
            isLoadingMore={isLoadingMore}
            onLoadMore={onLoadMore}
            onOpenKey={onOpenKey}
          />
        )}

        {!isLoading && result && ok && (op === 'PUT' || op === 'DELETE') && (
          <MutationSuccess
            operation={op}
            keyName={result.entry.params.key || ''}
            revision={result.entry.revision}
          />
        )}
      </div>
    </Panel>
  );
};

export default QueryResults;
