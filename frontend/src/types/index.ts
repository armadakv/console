// Server status types
export interface TableStatus {
  logSize: number;
  dbSize: number;
  leader: string;
  raftIndex: number;
  raftTerm: number;
  raftAppliedIndex: number;
}

export interface ServerStatus {
  id: string;
  name: string;
  status: string;
  message: string;
  config?: Record<string, any>;
  tables?: Record<string, TableStatus>;
  errors?: string[];
}

export interface StatusResponse {
  servers: ServerStatus[];
}

// Server info type
export interface Server {
  id: string;
  name: string;
  peerURLs: string[];
  clientURLs: string[];
}

// Cluster info types
export interface ClusterInfo {
  nodeId: string;
  nodeAddress: string;
  members: Server[];
}

// Table types
export interface Table {
  id: string;
  name: string;
}

// Key-value pair types
export interface KeyValuePair {
  key: string;
  value: string;
  createRevision?: number;
  modRevision?: number;
}

// Watch types
export type WatchMode = 'key' | 'prefix' | 'range' | 'all';

export interface WatchParams {
  table: string;
  mode: WatchMode;
  key?: string;
  prefix?: string;
  start?: string;
  end?: string;
  rev?: number;
  prevKv?: boolean;
  noPut?: boolean;
  noDelete?: boolean;
}

export interface WatchEvent {
  type: 'PUT' | 'DELETE';
  key: string;
  value?: string;
  createRevision: number;
  modRevision: number;
  prevKv?: KeyValuePair;
}

export interface WatchEventsMessage {
  revision: number;
  events: WatchEvent[];
}

export interface WatchProgressMessage {
  revision: number;
}

export interface WatchCanceledMessage {
  compactRevision?: number;
  reason?: string;
}

export interface WatchFailedMessage {
  message: string;
}

export interface ScanResult {
  pairs: KeyValuePair[];
  more: boolean;
}

// Table management types
export interface CreateTableRequest {
  name: string;
}

export interface CreateTableResponse {
  id: string;
}

type QueryResponse<T> = {
  status: 'success' | 'error';
  data: T;
};

type VectorResult = {
  metric: Record<string, string>;
  value: [number, string]; // Timestamp and value
};

type MatrixResult = {
  metric: Record<string, string>;
  values: [number, string][]; // Array of timestamp-value pairs
};

type ScalarResult = [number, string]; // Timestamp and value

type StringResult = string;

type QueryResult =
  | { resultType: 'vector'; result: VectorResult[] }
  | { resultType: 'matrix'; result: MatrixResult[] }
  | { resultType: 'scalar'; result: ScalarResult }
  | { resultType: 'string'; result: StringResult };

export type MetricsQueryResponse = QueryResponse<QueryResult>;

// Splash screen types
declare global {
  interface Window {
    hideSplashScreen?: () => void;
  }
}
