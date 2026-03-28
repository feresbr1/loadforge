import axios from 'axios';
import type { AxiosRequestConfig } from 'axios';
import pLimit from 'p-limit';
import { EventEmitter } from 'events';
import { calculateMetrics, calculatePerformanceRating, evaluateSLA, buildLatencyHistogram, percentile } from '../utils/metrics.ts';
import type {
  StressConfig, RequestResult, ErrorEntry, FinalResult,
  WaterfallEntry, Assertion, AssertionResult, ScenarioStep,
  EnvVariable, AuthConfig,
} from '../types/index.ts';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function avg(arr: number[]): number {
  return arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;
}

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
}

function interpolateObject(obj: unknown, vars: Record<string, string>): unknown {
  if (typeof obj === 'string') return interpolate(obj, vars);
  if (Array.isArray(obj)) return obj.map(item => interpolateObject(item, vars));
  if (obj && typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      result[interpolate(k, vars)] = interpolateObject(v, vars);
    }
    return result;
  }
  return obj;
}

function applyAuth(config: AxiosRequestConfig, auth: AuthConfig): void {
  if (!auth || auth.type === 'none') return;
  if (auth.type === 'bearer' && auth.bearer) {
    config.headers = { ...config.headers, Authorization: `Bearer ${auth.bearer.token}` };
  } else if (auth.type === 'basic' && auth.basic) {
    config.auth = { username: auth.basic.username, password: auth.basic.password };
  } else if (auth.type === 'apikey' && auth.apikey) {
    if (auth.apikey.in === 'header') {
      config.headers = { ...config.headers, [auth.apikey.key]: auth.apikey.value };
    } else {
      config.params = { ...config.params, [auth.apikey.key]: auth.apikey.value };
    }
  }
}

function evaluateAssertion(
  assertion: Assertion,
  statusCode: number,
  duration: number,
  responseBody: unknown,
  responseHeaders: Record<string, string>,
): boolean {
  try {
    switch (assertion.target) {
      case 'status': return compareNum(statusCode, assertion.operator, Number(assertion.value));
      case 'responseTime': return compareNum(duration, assertion.operator, Number(assertion.value));
      case 'bodyContains': {
        const bodyStr = typeof responseBody === 'string' ? responseBody : JSON.stringify(responseBody);
        return bodyStr.includes(String(assertion.value));
      }
      case 'bodyJson': {
        const val = getJsonPath(responseBody, assertion.path || '$');
        if (assertion.operator === 'exists') return val !== undefined;
        return compareAny(val, assertion.operator, assertion.value);
      }
      case 'headerExists': {
        const name = (assertion.headerName || '').toLowerCase();
        return Object.keys(responseHeaders).some(h => h.toLowerCase() === name);
      }
      case 'headerEquals': {
        const name = (assertion.headerName || '').toLowerCase();
        const headerVal = Object.entries(responseHeaders).find(([h]) => h.toLowerCase() === name)?.[1];
        return headerVal === String(assertion.value);
      }
      default: return false;
    }
  } catch {
    return false;
  }
}

function compareNum(actual: number, op: string, expected: number): boolean {
  switch (op) {
    case 'eq': return actual === expected;
    case 'neq': return actual !== expected;
    case 'lt': return actual < expected;
    case 'lte': return actual <= expected;
    case 'gt': return actual > expected;
    case 'gte': return actual >= expected;
    default: return false;
  }
}

function compareAny(actual: unknown, op: string, expected: string | number): boolean {
  if (typeof actual === 'number') return compareNum(actual, op, Number(expected));
  const a = String(actual), e = String(expected);
  switch (op) {
    case 'eq': return a === e;
    case 'neq': return a !== e;
    case 'contains': return a.includes(e);
    default: return false;
  }
}

function getJsonPath(obj: unknown, path: string): unknown {
  const parts = path.replace(/^\$\.?/, '').split('.').filter(Boolean);
  let current: unknown = obj;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function detectBottlenecks(metrics: ReturnType<typeof calculateMetrics>, config: StressConfig): string[] {
  const hints: string[] = [];
  if (metrics.p99 > metrics.avg * 3) {
    hints.push('High tail latency detected (p99 is 3x+ the average). The endpoint may have intermittent slow responses or resource contention.');
  }
  if (metrics.errorRate > 10) {
    hints.push(`High error rate (${metrics.errorRate}%). The server may be overwhelmed or rate-limiting requests.`);
  }
  if (metrics.max > config.timeout * 0.8) {
    hints.push('Some requests are approaching the timeout limit. Consider increasing the timeout or reducing concurrency.');
  }
  if (metrics.throughput < config.concurrency * 0.5 && metrics.total > 10) {
    hints.push('Throughput is significantly lower than concurrency level. The server may be the bottleneck.');
  }
  if (metrics.avg > 1000) {
    hints.push('Average response time exceeds 1 second. The endpoint may need optimization.');
  }
  if (metrics.p95 > 2000) {
    hints.push('95th percentile response time exceeds 2 seconds. Most users will experience poor performance.');
  }
  if (metrics.p90 > metrics.avg * 2 && metrics.total > 20) {
    hints.push('p90 is 2x the average - significant variance in response times. Consider investigating outlier requests.');
  }
  if (hints.length === 0) {
    hints.push('No significant bottlenecks detected. The endpoint handled the load well.');
  }
  return hints;
}

export class StressEngine extends EventEmitter {
  private config: StressConfig;
  private results: RequestResult[] = [];
  private allResults: RequestResult[] = [];
  private errors: ErrorEntry[] = [];
  private statusCodes: Record<string, number> = {};
  private startTime: number = 0;
  private aborted: boolean = false;
  public isCompleted: boolean = false;
  private requestsSent: number = 0;
  private metricsInterval: ReturnType<typeof setInterval> | null = null;
  private waterfall: WaterfallEntry[] = [];
  private assertionCounters: Map<string, { passed: number; failed: number }> = new Map();
  private envVars: Record<string, string> = {};
  private warmUpCount: number = 0;
  private warmUpDone: boolean = false;
  private stepResults: Map<string, RequestResult[]> = new Map();

  constructor(config: Partial<StressConfig> & { url: string }) {
    super();

    const envVariables = config.envVariables || [];
    for (const v of envVariables) {
      if (v.enabled) this.envVars[v.key] = v.value;
    }

    this.config = {
      url: config.url,
      method: (config.method || 'GET').toUpperCase(),
      headers: config.headers || {},
      body: config.body || null,
      totalRequests: config.totalRequests || 100,
      concurrency: config.concurrency || 10,
      rampUpTime: config.rampUpTime || 0,
      duration: config.duration || 0,
      requestDelay: config.requestDelay || 0,
      timeout: config.timeout || 30000,
      auth: config.auth || { type: 'none' },
      assertions: config.assertions || [],
      sla: config.sla || {},
      envVariables: envVariables,
      warmUpRequests: config.warmUpRequests || 0,
      scenario: config.scenario || [],
    };

    for (const a of this.config.assertions) {
      this.assertionCounters.set(a.id, { passed: 0, failed: 0 });
    }
  }

  abort(): void {
    this.aborted = true;
  }

  async run(): Promise<FinalResult> {
    this.startTime = Date.now();
    this.emit('started', { config: this.config, startTime: this.startTime });

    this.metricsInterval = setInterval(() => this.emitLiveMetrics(), 500);

    try {
      if (this.config.warmUpRequests > 0) {
        const limit = pLimit(this.config.concurrency);
        const warmUpTasks: Promise<RequestResult | undefined>[] = [];
        for (let i = 0; i < this.config.warmUpRequests && !this.aborted; i++) {
          warmUpTasks.push(limit(() => this.sendRequest(i, true)));
        }
        await Promise.allSettled(warmUpTasks);
        this.warmUpCount = this.config.warmUpRequests;
        this.warmUpDone = true;
        this.results = [];
        this.errors = [];
        this.statusCodes = {};
        this.requestsSent = 0;
        this.startTime = Date.now();
      }

      if (this.config.duration > 0) {
        await this.runDurationBased();
      } else {
        await this.runRequestBased();
      }
    } finally {
      if (this.metricsInterval) clearInterval(this.metricsInterval);
    }

    const finalMetrics = this.computeFinalMetrics();
    this.isCompleted = true;
    this.emit('completed', finalMetrics);
    return finalMetrics;
  }

  private async runRequestBased(): Promise<void> {
    const { totalRequests, concurrency, rampUpTime, requestDelay } = this.config;

    if (rampUpTime > 0) {
      await this.runWithRampUp(totalRequests, concurrency, rampUpTime, requestDelay);
    } else {
      const limit = pLimit(concurrency);
      const tasks: Promise<RequestResult | undefined>[] = [];
      for (let i = 0; i < totalRequests; i++) {
        if (this.aborted) break;
        tasks.push(limit(() => this.sendRequest(i)));
        if (requestDelay > 0 && i < totalRequests - 1) {
          await sleep(requestDelay);
        }
      }
      await Promise.allSettled(tasks);
    }
  }

  private async runDurationBased(): Promise<void> {
    const { concurrency, rampUpTime, duration, requestDelay } = this.config;
    const endTime = this.startTime + duration * 1000;
    let index = 0;

    if (rampUpTime > 0) {
      while (Date.now() < endTime && !this.aborted) {
        const elapsed = (Date.now() - this.startTime) / 1000;
        const currentConcurrency = elapsed < rampUpTime
          ? Math.max(1, Math.floor((elapsed / rampUpTime) * concurrency))
          : concurrency;
        const limit = pLimit(currentConcurrency);
        const batch: Promise<RequestResult | undefined>[] = [];
        for (let i = 0; i < currentConcurrency && !this.aborted; i++) {
          batch.push(limit(() => this.sendRequest(index++)));
        }
        await Promise.allSettled(batch);
        if (requestDelay > 0) await sleep(requestDelay);
      }
    } else {
      const limit = pLimit(concurrency);
      const pending = new Set<Promise<RequestResult | undefined>>();
      while (Date.now() < endTime && !this.aborted) {
        const task = limit(() => this.sendRequest(index++));
        pending.add(task);
        task.finally(() => pending.delete(task));
        if (pending.size >= concurrency) await Promise.race(pending);
        if (requestDelay > 0) await sleep(requestDelay);
      }
      await Promise.allSettled([...pending]);
    }
  }

  private async runWithRampUp(totalRequests: number, maxConcurrency: number, rampUpTime: number, requestDelay: number): Promise<void> {
    const rampSteps = Math.min(10, Math.ceil(rampUpTime));
    const stepDuration = (rampUpTime * 1000) / rampSteps;
    const requestsPerStep = Math.ceil(totalRequests / rampSteps);
    let index = 0;

    for (let step = 0; step < rampSteps && index < totalRequests && !this.aborted; step++) {
      const progress = (step + 1) / rampSteps;
      const currentConcurrency = Math.max(1, Math.floor(progress * maxConcurrency));
      const limit = pLimit(currentConcurrency);
      const stepRequests = Math.min(requestsPerStep, totalRequests - index);
      const tasks: Promise<RequestResult | undefined>[] = [];
      for (let i = 0; i < stepRequests && !this.aborted; i++) {
        tasks.push(limit(() => this.sendRequest(index++)));
        if (requestDelay > 0) await sleep(requestDelay);
      }
      await Promise.allSettled(tasks);
      const stepElapsed = Date.now() - (this.startTime + step * stepDuration);
      if (stepElapsed < stepDuration) await sleep(stepDuration - stepElapsed);
    }
  }

  private async sendRequest(index: number, isWarmUp: boolean = false): Promise<RequestResult | undefined> {
    if (this.aborted) return undefined;

    const isScenario = this.config.scenario.length > 0;

    if (isScenario) {
      return this.sendScenarioRequest(index, isWarmUp);
    }

    const start = Date.now();
    this.requestsSent++;

    const url = interpolate(this.config.url, this.envVars);
    const headers = Object.fromEntries(
      Object.entries(this.config.headers).map(([k, v]) => [interpolate(k, this.envVars), interpolate(v, this.envVars)])
    );
    const body = interpolateObject(this.config.body, this.envVars);

    const axiosConfig: AxiosRequestConfig = {
      method: this.config.method as any,
      url,
      headers,
      data: body,
      timeout: this.config.timeout,
      validateStatus: () => true,
    };
    applyAuth(axiosConfig, this.config.auth);

    try {
      const response = await axios(axiosConfig);
      const duration = Date.now() - start;

      let assertionsPassed = 0;
      let assertionsFailed = 0;
      const responseHeaders = Object.fromEntries(
        Object.entries(response.headers).map(([k, v]) => [k, String(v)])
      );
      for (const assertion of this.config.assertions) {
        const passed = evaluateAssertion(assertion, response.status, duration, response.data, responseHeaders);
        if (passed) {
          assertionsPassed++;
          const counter = this.assertionCounters.get(assertion.id);
          if (counter) counter.passed++;
        } else {
          assertionsFailed++;
          const counter = this.assertionCounters.get(assertion.id);
          if (counter) counter.failed++;
        }
      }

      const result: RequestResult = {
        index,
        statusCode: response.status,
        duration,
        timestamp: Date.now(),
        success: response.status >= 200 && response.status < 400 && assertionsFailed === 0,
        size: JSON.stringify(response.data).length,
        assertionsPassed,
        assertionsFailed,
      };

      if (!isWarmUp) {
        this.results.push(result);
        const statusKey = String(response.status);
        this.statusCodes[statusKey] = (this.statusCodes[statusKey] || 0) + 1;
        this.waterfall.push({
          index,
          startOffset: start - this.startTime,
          duration,
          statusCode: response.status,
          success: result.success,
        });
      }
      this.allResults.push(result);
      return result;
    } catch (error: unknown) {
      const duration = Date.now() - start;
      const axiosErr = error as { code?: string; message: string };
      const errorResult: RequestResult = {
        index, statusCode: 0, duration, timestamp: Date.now(),
        success: false, error: axiosErr.code || axiosErr.message,
      };
      if (!isWarmUp) {
        this.results.push(errorResult);
        this.errors.push({ index, message: axiosErr.message, code: axiosErr.code });
        this.statusCodes['error'] = (this.statusCodes['error'] || 0) + 1;
        this.waterfall.push({
          index, startOffset: start - this.startTime, duration, statusCode: 0, success: false,
        });
      }
      this.allResults.push(errorResult);
      return errorResult;
    }
  }

  private async sendScenarioRequest(index: number, isWarmUp: boolean): Promise<RequestResult | undefined> {
    const steps = this.config.scenario;
    const localVars = { ...this.envVars };
    let totalDuration = 0;
    let overallSuccess = true;

    for (let si = 0; si < steps.length && !this.aborted; si++) {
      const step = steps[si];
      if (step.delayBefore > 0) await sleep(step.delayBefore);

      const start = Date.now();
      this.requestsSent++;

      const url = interpolate(step.url, localVars);
      const headers = Object.fromEntries(
        Object.entries(step.headers).map(([k, v]) => [interpolate(k, localVars), interpolate(v, localVars)])
      );
      const body = interpolateObject(step.body, localVars);

      const axiosConfig: AxiosRequestConfig = {
        method: step.method as any,
        url,
        headers,
        data: body,
        timeout: this.config.timeout,
        validateStatus: () => true,
      };
      applyAuth(axiosConfig, this.config.auth);

      try {
        const response = await axios(axiosConfig);
        const duration = Date.now() - start;
        totalDuration += duration;

        for (const ext of step.extractors) {
          try {
            if (ext.source === 'body') {
              const val = getJsonPath(response.data, ext.path);
              if (val !== undefined) localVars[ext.name] = String(val);
            } else if (ext.source === 'header') {
              const hVal = Object.entries(response.headers).find(([h]) => h.toLowerCase() === ext.path.toLowerCase())?.[1];
              if (hVal) localVars[ext.name] = String(hVal);
            } else if (ext.source === 'status') {
              localVars[ext.name] = String(response.status);
            }
          } catch {}
        }

        const responseHeaders = Object.fromEntries(
          Object.entries(response.headers).map(([k, v]) => [k, String(v)])
        );
        let stepAssertionsFailed = 0;
        for (const assertion of step.assertions) {
          const passed = evaluateAssertion(assertion, response.status, duration, response.data, responseHeaders);
          if (!passed) stepAssertionsFailed++;
        }

        const stepSuccess = response.status >= 200 && response.status < 400 && stepAssertionsFailed === 0;
        if (!stepSuccess) overallSuccess = false;

        if (!isWarmUp) {
          const stepResult: RequestResult = {
            index: index * 1000 + si,
            statusCode: response.status,
            duration,
            timestamp: Date.now(),
            success: stepSuccess,
            size: JSON.stringify(response.data).length,
            stepIndex: si,
            stepName: step.name,
          };

          const stepKey = step.name || `Step ${si + 1}`;
          if (!this.stepResults.has(stepKey)) this.stepResults.set(stepKey, []);
          this.stepResults.get(stepKey)!.push(stepResult);

          const statusKey = String(response.status);
          this.statusCodes[statusKey] = (this.statusCodes[statusKey] || 0) + 1;

          this.waterfall.push({
            index: index * 1000 + si,
            startOffset: start - this.startTime,
            duration,
            statusCode: response.status,
            success: stepSuccess,
            stepName: stepKey,
          });
        }
      } catch (error: unknown) {
        const duration = Date.now() - start;
        totalDuration += duration;
        overallSuccess = false;
        const axiosErr = error as { code?: string; message: string };
        if (!isWarmUp) {
          this.errors.push({ index: index * 1000 + si, message: axiosErr.message, code: axiosErr.code });
          this.statusCodes['error'] = (this.statusCodes['error'] || 0) + 1;
        }
      }
    }

    const result: RequestResult = {
      index,
      statusCode: overallSuccess ? 200 : 500,
      duration: totalDuration,
      timestamp: Date.now(),
      success: overallSuccess,
    };

    if (!isWarmUp) this.results.push(result);
    this.allResults.push(result);
    return result;
  }

  private emitLiveMetrics(): void {
    if (this.results.length === 0) return;
    const elapsed = (Date.now() - this.startTime) / 1000;
    const responseTimes = this.results.map(r => r.duration);
    const successful = this.results.filter(r => r.success).length;
    const failed = this.results.length - successful;

    const totalAssertions = this.results.reduce((a, r) => a + (r.assertionsPassed || 0) + (r.assertionsFailed || 0), 0);
    const passedAssertions = this.results.reduce((a, r) => a + (r.assertionsPassed || 0), 0);

    this.emit('metrics', {
      timestamp: Date.now(),
      elapsed: Math.round(elapsed * 10) / 10,
      requestsSent: this.requestsSent,
      completed: this.results.length,
      successful,
      failed,
      errorRate: this.results.length > 0 ? Math.round((failed / this.results.length) * 10000) / 100 : 0,
      throughput: elapsed > 0 ? Math.round((this.results.length / elapsed) * 100) / 100 : 0,
      avgResponseTime: Math.round(avg(responseTimes)),
      minResponseTime: Math.min(...responseTimes),
      maxResponseTime: Math.max(...responseTimes),
      statusCodes: { ...this.statusCodes },
      assertionsPassRate: totalAssertions > 0 ? Math.round((passedAssertions / totalAssertions) * 10000) / 100 : undefined,
    });
  }

  private computeFinalMetrics(): FinalResult {
    const elapsed = (Date.now() - this.startTime) / 1000;
    const responseTimes = this.results.map(r => r.duration).sort((a, b) => a - b);
    const successful = this.results.filter(r => r.success).length;
    const failed = this.results.length - successful;

    const metrics = calculateMetrics(responseTimes, successful, failed, elapsed);
    const rating = calculatePerformanceRating(metrics);

    const responseTimeStats = {
      min: metrics.min, max: metrics.max, avg: metrics.avg,
      median: metrics.median, p75: metrics.p75, p90: metrics.p90,
      p95: metrics.p95, p99: metrics.p99,
    };

    const hasSLA = Object.values(this.config.sla).some(v => v != null);
    const slaResult = hasSLA ? evaluateSLA(responseTimeStats, metrics, this.config.sla) : null;

    const assertionResults: AssertionResult[] = [];
    for (const assertion of this.config.assertions) {
      const counter = this.assertionCounters.get(assertion.id);
      if (counter) {
        const total = counter.passed + counter.failed;
        assertionResults.push({
          assertion,
          passed: counter.passed,
          failed: counter.failed,
          passRate: total > 0 ? Math.round((counter.passed / total) * 10000) / 100 : 100,
        });
      }
    }

    let stepMetrics: FinalResult['stepMetrics'];
    if (this.stepResults.size > 0) {
      stepMetrics = {};
      for (const [name, results] of this.stepResults) {
        const s = results.filter(r => r.success).length;
        const f = results.length - s;
        stepMetrics[name] = {
          count: results.length,
          avgResponseTime: Math.round(avg(results.map(r => r.duration))),
          errorRate: results.length > 0 ? Math.round((f / results.length) * 10000) / 100 : 0,
        };
      }
    }

    const waterfallCapped = this.waterfall.length > 2000
      ? this.waterfall.filter((_, i) => i % Math.ceil(this.waterfall.length / 2000) === 0)
      : this.waterfall;

    return {
      config: this.config,
      startTime: this.startTime,
      endTime: Date.now(),
      duration: Math.round(elapsed * 100) / 100,
      totalRequests: this.results.length,
      successful,
      failed,
      errorRate: metrics.errorRate,
      throughput: metrics.throughput,
      responseTimes: responseTimeStats,
      statusCodes: { ...this.statusCodes },
      errors: this.errors.slice(0, 50),
      rating,
      bottlenecks: detectBottlenecks(metrics, this.config),
      assertionResults,
      slaResult,
      waterfall: waterfallCapped,
      latencyHistogram: buildLatencyHistogram(responseTimes),
      stepMetrics,
      warmUpExcluded: this.warmUpCount,
    };
  }
}
