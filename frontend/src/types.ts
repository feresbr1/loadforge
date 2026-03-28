// ── Auth ──────────────────────────────────────────────
export type AuthType = 'none' | 'bearer' | 'basic' | 'apikey';

export interface AuthConfig {
  type: AuthType;
  bearer?: { token: string };
  basic?: { username: string; password: string };
  apikey?: { key: string; value: string; in: 'header' | 'query' };
}

// ── Assertions ───────────────────────────────────────
export type AssertionTarget = 'status' | 'responseTime' | 'bodyContains' | 'bodyJson' | 'headerExists' | 'headerEquals';
export type AssertionOperator = 'eq' | 'neq' | 'lt' | 'lte' | 'gt' | 'gte' | 'contains' | 'exists';

export interface Assertion {
  id: string;
  target: AssertionTarget;
  operator: AssertionOperator;
  value: string | number;
  path?: string;
  headerName?: string;
}

export interface AssertionResult {
  assertion: Assertion;
  passed: number;
  failed: number;
  passRate: number;
}

// ── SLA Thresholds ───────────────────────────────────
export interface SLAThresholds {
  maxAvgResponseTime?: number;
  maxP95ResponseTime?: number;
  maxP99ResponseTime?: number;
  maxErrorRate?: number;
  minThroughput?: number;
  maxResponseTime?: number;
}

export interface SLAResult {
  passed: boolean;
  checks: {
    name: string;
    target: string;
    actual: string;
    passed: boolean;
  }[];
}

// ── Environment Variables ────────────────────────────
export interface EnvVariable {
  key: string;
  value: string;
  enabled: boolean;
}

// ── Scenario Steps ───────────────────────────────────
export interface ScenarioStep {
  id: string;
  name: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  extractors: VariableExtractor[];
  assertions: Assertion[];
  delayBefore: number;
}

export interface VariableExtractor {
  name: string;
  source: 'body' | 'header' | 'status';
  path: string;
}

// ── Waterfall ────────────────────────────────────────
export interface WaterfallEntry {
  index: number;
  startOffset: number;
  duration: number;
  statusCode: number;
  success: boolean;
  stepName?: string;
}

// ── Core Config ──────────────────────────────────────
export interface StressConfig {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  totalRequests?: number;
  concurrency: number;
  rampUpTime: number;
  duration: number;
  requestDelay: number;
  timeout: number;
  auth: AuthConfig;
  assertions: Assertion[];
  sla: SLAThresholds;
  envVariables: EnvVariable[];
  warmUpRequests: number;
  scenario: ScenarioStep[];
}

export interface LiveMetrics {
  timestamp: number;
  elapsed: number;
  requestsSent: number;
  completed: number;
  successful: number;
  failed: number;
  errorRate: number;
  throughput: number;
  avgResponseTime: number;
  minResponseTime: number;
  maxResponseTime: number;
  statusCodes: Record<string, number>;
  assertionsPassRate?: number;
  currentStep?: string;
}

export interface PerformanceRating {
  grade: 'Excellent' | 'Good' | 'Moderate' | 'Poor' | 'Failed';
  score: number;
  color: string;
  description: string;
}

export interface ResponseTimeStats {
  min: number;
  max: number;
  avg: number;
  median: number;
  p75: number;
  p90: number;
  p95: number;
  p99: number;
}

export interface ErrorEntry {
  index: number;
  message: string;
  code?: string;
}

export interface FinalResult {
  config: StressConfig;
  startTime: number;
  endTime: number;
  duration: number;
  totalRequests: number;
  successful: number;
  failed: number;
  errorRate: number;
  throughput: number;
  responseTimes: ResponseTimeStats;
  statusCodes: Record<string, number>;
  errors: ErrorEntry[];
  rating: PerformanceRating;
  bottlenecks: string[];
  assertionResults: AssertionResult[];
  slaResult: SLAResult | null;
  waterfall: WaterfallEntry[];
  latencyHistogram: [string, number][];
  stepMetrics?: Record<string, { count: number; avgResponseTime: number; errorRate: number }>;
  warmUpExcluded: number;
  name?: string;
}

export interface HistoryEntry extends FinalResult {
  id: string;
  savedAt: string;
  name: string;
}

export interface SSEEvent {
  type: 'started' | 'metrics' | 'completed' | 'error';
  testId: string;
  isHighLoad?: boolean;
  metrics?: LiveMetrics;
  result?: FinalResult;
  error?: string;
}

export interface FormConfig {
  url: string;
  method: string;
  totalRequests: number;
  concurrency: number;
  rampUpTime: number;
  duration: number;
  requestDelay: number;
  timeout: number;
  headers: { key: string; value: string }[];
  body: string;
  auth: AuthConfig;
  assertions: Assertion[];
  sla: SLAThresholds;
  envVariables: EnvVariable[];
  warmUpRequests: number;
  scenario: ScenarioStep[];
  mode: 'single' | 'scenario';
}
