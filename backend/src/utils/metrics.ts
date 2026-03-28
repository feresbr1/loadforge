import type { MetricsData, PerformanceRating, SLAThresholds, SLAResult, ResponseTimeStats } from '../types/index.ts';

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, index)];
}

export function calculateMetrics(
  responseTimes: number[],
  successful: number,
  failed: number,
  elapsed: number
): MetricsData {
  const total = successful + failed;
  const sorted = [...responseTimes].sort((a, b) => a - b);

  return {
    total,
    successful,
    failed,
    errorRate: total > 0 ? Math.round((failed / total) * 10000) / 100 : 0,
    throughput: elapsed > 0 ? Math.round((total / elapsed) * 100) / 100 : 0,
    min: sorted.length > 0 ? sorted[0] : 0,
    max: sorted.length > 0 ? sorted[sorted.length - 1] : 0,
    avg: sorted.length > 0 ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : 0,
    median: percentile(sorted, 50),
    p75: percentile(sorted, 75),
    p90: percentile(sorted, 90),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
  };
}

export function calculatePerformanceRating(metrics: MetricsData): PerformanceRating {
  const { avg, errorRate, p95 } = metrics;

  if (errorRate > 20) return { grade: 'Failed', score: 1, color: '#ef4444', description: 'Endpoint is unreliable under this load.' };
  if (errorRate > 10) return { grade: 'Failed', score: 2, color: '#ef4444', description: 'High error rate indicates the endpoint cannot handle this load.' };
  if (errorRate > 5) return { grade: 'Poor', score: 3, color: '#f97316', description: 'Significant error rate. The endpoint struggles under this load.' };

  if (avg < 200 && p95 < 500 && errorRate < 1) {
    return { grade: 'Excellent', score: 5, color: '#22c55e', description: 'Fast response times with minimal errors. Excellent performance.' };
  }
  if (avg < 500 && p95 < 1000 && errorRate < 2) {
    return { grade: 'Good', score: 4, color: '#84cc16', description: 'Acceptable response times. The endpoint handles this load well.' };
  }
  if (avg < 1000 && errorRate < 5) {
    return { grade: 'Moderate', score: 3, color: '#eab308', description: 'Response times are noticeable. Consider optimization.' };
  }
  if (avg < 2000) {
    return { grade: 'Poor', score: 2, color: '#f97316', description: 'Slow response times. The endpoint needs optimization.' };
  }

  return { grade: 'Failed', score: 1, color: '#ef4444', description: 'Very slow response times. The endpoint cannot handle this load.' };
}

export function evaluateSLA(stats: ResponseTimeStats, metrics: MetricsData, sla: SLAThresholds): SLAResult {
  const checks: SLAResult['checks'] = [];

  if (sla.maxAvgResponseTime != null) {
    checks.push({
      name: 'Avg Response Time',
      target: `< ${sla.maxAvgResponseTime}ms`,
      actual: `${stats.avg}ms`,
      passed: stats.avg <= sla.maxAvgResponseTime,
    });
  }
  if (sla.maxP95ResponseTime != null) {
    checks.push({
      name: 'P95 Response Time',
      target: `< ${sla.maxP95ResponseTime}ms`,
      actual: `${stats.p95}ms`,
      passed: stats.p95 <= sla.maxP95ResponseTime,
    });
  }
  if (sla.maxP99ResponseTime != null) {
    checks.push({
      name: 'P99 Response Time',
      target: `< ${sla.maxP99ResponseTime}ms`,
      actual: `${stats.p99}ms`,
      passed: stats.p99 <= sla.maxP99ResponseTime,
    });
  }
  if (sla.maxErrorRate != null) {
    checks.push({
      name: 'Error Rate',
      target: `< ${sla.maxErrorRate}%`,
      actual: `${metrics.errorRate}%`,
      passed: metrics.errorRate <= sla.maxErrorRate,
    });
  }
  if (sla.minThroughput != null) {
    checks.push({
      name: 'Throughput',
      target: `> ${sla.minThroughput} req/s`,
      actual: `${metrics.throughput} req/s`,
      passed: metrics.throughput >= sla.minThroughput,
    });
  }
  if (sla.maxResponseTime != null) {
    checks.push({
      name: 'Max Response Time',
      target: `< ${sla.maxResponseTime}ms`,
      actual: `${stats.max}ms`,
      passed: stats.max <= sla.maxResponseTime,
    });
  }

  return {
    passed: checks.length === 0 || checks.every(c => c.passed),
    checks,
  };
}

export function buildLatencyHistogram(responseTimes: number[]): [string, number][] {
  if (responseTimes.length === 0) return [];

  const buckets: [number, number, string][] = [
    [0, 50, '0-50ms'],
    [50, 100, '50-100ms'],
    [100, 200, '100-200ms'],
    [200, 300, '200-300ms'],
    [300, 500, '300-500ms'],
    [500, 750, '500-750ms'],
    [750, 1000, '750ms-1s'],
    [1000, 2000, '1-2s'],
    [2000, 5000, '2-5s'],
    [5000, Infinity, '5s+'],
  ];

  const counts = new Map<string, number>();
  for (const [, , label] of buckets) counts.set(label, 0);

  for (const time of responseTimes) {
    for (const [min, max, label] of buckets) {
      if (time >= min && time < max) {
        counts.set(label, (counts.get(label) || 0) + 1);
        break;
      }
    }
  }
  const result: [string, number][] = [];
  const entries = [...counts.entries()];
  let firstNonZero = entries.findIndex(([, v]) => v > 0);
  let lastNonZero = entries.length - 1;
  while (lastNonZero > 0 && entries[lastNonZero][1] === 0) lastNonZero--;

  for (let i = firstNonZero; i <= lastNonZero; i++) {
    result.push(entries[i]);
  }

  return result;
}
