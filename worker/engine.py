import asyncio
import time
import json
import re
import math
import ssl
from typing import Any, Optional
from dataclasses import dataclass, field

import aiohttp
from aiohttp import BasicAuth, TCPConnector

from models import StressConfig, Assertion, ScenarioStep, AuthConfig



def interpolate(template: str, variables: dict[str, str]) -> str:
    """Replace {{var}} placeholders."""
    def replacer(m: re.Match) -> str:
        return variables.get(m.group(1), m.group(0))
    return re.sub(r"\{\{(\w+)\}\}", replacer, template)


def interpolate_obj(obj: Any, variables: dict[str, str]) -> Any:
    if isinstance(obj, str):
        return interpolate(obj, variables)
    if isinstance(obj, dict):
        return {interpolate(k, variables): interpolate_obj(v, variables) for k, v in obj.items()}
    if isinstance(obj, list):
        return [interpolate_obj(item, variables) for item in obj]
    return obj


def get_json_path(obj: Any, path: str) -> Any:
    """Simple $.foo.bar.0 path evaluator."""
    parts = path.lstrip("$.").split(".")
    current = obj
    for part in parts:
        if not part:
            continue
        if isinstance(current, dict):
            current = current.get(part)
        elif isinstance(current, list):
            try:
                current = current[int(part)]
            except (ValueError, IndexError):
                return None
        else:
            return None
    return current


def compare_num(actual: float, op: str, expected: float) -> bool:
    ops = {"eq": actual == expected, "neq": actual != expected,
           "lt": actual < expected, "lte": actual <= expected,
           "gt": actual > expected, "gte": actual >= expected}
    return ops.get(op, False)


def evaluate_assertion(
    assertion: Assertion,
    status: int,
    duration_ms: float,
    body: Any,
    headers: dict[str, str],
) -> bool:
    try:
        t = assertion.target
        op = assertion.operator
        val = assertion.value

        if t == "status":
            return compare_num(status, op, float(val))
        if t == "responseTime":
            return compare_num(duration_ms, op, float(val))
        if t == "bodyContains":
            body_str = body if isinstance(body, str) else json.dumps(body)
            return str(val) in body_str
        if t == "bodyJson":
            extracted = get_json_path(body, assertion.path or "$")
            if op == "exists":
                return extracted is not None
            if isinstance(extracted, (int, float)):
                return compare_num(extracted, op, float(val))
            return str(extracted) == str(val) if op == "eq" else str(extracted) != str(val)
        if t == "headerExists":
            name_lower = (assertion.headerName or "").lower()
            return any(h.lower() == name_lower for h in headers)
        if t == "headerEquals":
            name_lower = (assertion.headerName or "").lower()
            header_val = next((v for k, v in headers.items() if k.lower() == name_lower), None)
            return header_val == str(val)
    except Exception:
        pass
    return False


def percentile(sorted_values: list[float], p: float) -> float:
    if not sorted_values:
        return 0.0
    idx = math.ceil((p / 100) * len(sorted_values)) - 1
    return sorted_values[max(0, idx)]


def build_histogram(times: list[float]) -> list[tuple[str, int]]:
    if not times:
        return []
    buckets = [
        (0, 50, "0-50ms"), (50, 100, "50-100ms"), (100, 200, "100-200ms"),
        (200, 300, "200-300ms"), (300, 500, "300-500ms"), (500, 750, "500-750ms"),
        (750, 1000, "750ms-1s"), (1000, 2000, "1-2s"), (2000, 5000, "2-5s"),
        (5000, float("inf"), "5s+"),
    ]
    counts: dict[str, int] = {label: 0 for _, _, label in buckets}
    for t in times:
        for lo, hi, label in buckets:
            if lo <= t < hi:
                counts[label] += 1
                break
    entries = list(counts.items())
    first = next((i for i, (_, v) in enumerate(entries) if v > 0), 0)
    last = len(entries) - 1
    while last > 0 and entries[last][1] == 0:
        last -= 1
    return entries[first:last + 1]



@dataclass
class RequestResult:
    index: int
    status_code: int
    duration: float
    timestamp: float
    success: bool
    size: int = 0
    error: Optional[str] = None
    step_index: int = 0
    step_name: str = ""
    assertions_passed: int = 0
    assertions_failed: int = 0


@dataclass
class WaterfallEntry:
    index: int
    start_offset: float
    duration: float
    status_code: int
    success: bool
    step_name: str = ""


@dataclass
class LiveMetrics:
    timestamp: float
    elapsed: float
    requests_sent: int
    completed: int
    successful: int
    failed: int
    error_rate: float
    throughput: float
    avg_response_time: float
    min_response_time: float
    max_response_time: float
    status_codes: dict[str, int]
    assertions_pass_rate: Optional[float] = None


class StressEngine:
    def __init__(self, config: StressConfig):
        self.config = config
        self.results: list[RequestResult] = []
        self.waterfall: list[WaterfallEntry] = []
        self.errors: list[dict] = []
        self.status_codes: dict[str, int] = {}
        self.start_time: float = 0
        self.requests_sent: int = 0
        self.aborted: bool = False
        self.warm_up_count: int = 0

        self.env_vars: dict[str, str] = {
            v.key: v.value for v in config.envVariables if v.enabled
        }

        self.assertion_counters: dict[str, dict[str, int]] = {
            a.id: {"passed": 0, "failed": 0} for a in config.assertions
        }

        self.step_results: dict[str, list[RequestResult]] = {}

        self._on_metrics: Optional[callable] = None
        self._on_completed: Optional[callable] = None

    def on_metrics(self, callback):
        self._on_metrics = callback

    def on_completed(self, callback):
        self._on_completed = callback

    def abort(self):
        self.aborted = True

    async def run(self) -> dict:
        self.start_time = time.monotonic()

        ssl_ctx = ssl.create_default_context()
        ssl_ctx.check_hostname = False
        ssl_ctx.verify_mode = ssl.CERT_NONE
        connector = TCPConnector(
            limit=self.config.concurrency + 50,
            limit_per_host=self.config.concurrency + 50,
            ttl_dns_cache=300,
            ssl=ssl_ctx,
        )
        timeout = aiohttp.ClientTimeout(
            total=self.config.timeout / 1000,
            connect=min(10, self.config.timeout / 1000),
        )

        async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
            metrics_task = asyncio.create_task(self._emit_metrics_loop())

            try:
                if self.config.warmUpRequests > 0:
                    sem = asyncio.Semaphore(self.config.concurrency)
                    tasks = [
                        self._send_with_sem(session, sem, i, is_warm_up=True)
                        for i in range(self.config.warmUpRequests)
                    ]
                    await asyncio.gather(*tasks, return_exceptions=True)
                    self.warm_up_count = self.config.warmUpRequests
                    self.results.clear()
                    self.errors.clear()
                    self.status_codes.clear()
                    self.requests_sent = 0
                    self.start_time = time.monotonic()

                if self.config.duration > 0:
                    await self._run_duration_based(session)
                elif self.config.rampUpTime > 0:
                    await self._run_ramp_up(session)
                else:
                    await self._run_request_based(session)

            finally:
                metrics_task.cancel()
                try:
                    await metrics_task
                except asyncio.CancelledError:
                    pass

        result = self._compute_final()
        if self._on_completed:
            await self._on_completed(result)
        return result

    async def _run_request_based(self, session: aiohttp.ClientSession):
        sem = asyncio.Semaphore(self.config.concurrency)
        delay = self.config.requestDelay / 1000 if self.config.requestDelay > 0 else 0

        tasks = []
        for i in range(self.config.totalRequests):
            if self.aborted:
                break
            tasks.append(asyncio.create_task(
                self._send_with_sem(session, sem, i)
            ))
            if delay > 0:
                await asyncio.sleep(delay)

        await asyncio.gather(*tasks, return_exceptions=True)

    async def _run_duration_based(self, session: aiohttp.ClientSession):
        sem = asyncio.Semaphore(self.config.concurrency)
        delay = self.config.requestDelay / 1000 if self.config.requestDelay > 0 else 0
        end_time = self.start_time + self.config.duration
        index = 0
        pending: set[asyncio.Task] = set()

        while time.monotonic() < end_time and not self.aborted:
            task = asyncio.create_task(self._send_with_sem(session, sem, index))
            pending.add(task)
            task.add_done_callback(pending.discard)
            index += 1

            if len(pending) >= self.config.concurrency:
                done, _ = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
            if delay > 0:
                await asyncio.sleep(delay)

        if pending:
            await asyncio.gather(*pending, return_exceptions=True)

    async def _run_ramp_up(self, session: aiohttp.ClientSession):
        total = self.config.totalRequests
        max_conc = self.config.concurrency
        ramp_time = self.config.rampUpTime
        delay = self.config.requestDelay / 1000 if self.config.requestDelay > 0 else 0

        steps = min(10, math.ceil(ramp_time))
        step_duration = ramp_time / steps
        reqs_per_step = math.ceil(total / steps)
        index = 0

        for step in range(steps):
            if index >= total or self.aborted:
                break
            progress = (step + 1) / steps
            current_conc = max(1, int(progress * max_conc))
            sem = asyncio.Semaphore(current_conc)
            step_reqs = min(reqs_per_step, total - index)

            tasks = []
            step_start = time.monotonic()
            for _ in range(step_reqs):
                if self.aborted:
                    break
                tasks.append(asyncio.create_task(
                    self._send_with_sem(session, sem, index)
                ))
                index += 1
                if delay > 0:
                    await asyncio.sleep(delay)

            await asyncio.gather(*tasks, return_exceptions=True)

            elapsed = time.monotonic() - step_start
            if elapsed < step_duration:
                await asyncio.sleep(step_duration - elapsed)

    async def _send_with_sem(
        self, session: aiohttp.ClientSession, sem: asyncio.Semaphore,
        index: int, is_warm_up: bool = False,
    ):
        async with sem:
            if self.aborted:
                return
            if self.config.scenario:
                await self._send_scenario(session, index, is_warm_up)
            else:
                await self._send_single(session, index, is_warm_up)

    async def _send_single(
        self, session: aiohttp.ClientSession, index: int, is_warm_up: bool,
    ):
        self.requests_sent += 1
        url = interpolate(self.config.url, self.env_vars)
        headers = {
            interpolate(k, self.env_vars): interpolate(v, self.env_vars)
            for k, v in self.config.headers.items()
        }
        body = interpolate_obj(self.config.body, self.env_vars)

        auth_obj, extra_headers, params = self._build_auth()
        headers.update(extra_headers)
        kwargs: dict[str, Any] = {"headers": headers, "params": params}
        if auth_obj:
            kwargs["auth"] = auth_obj
        method = self.config.method.upper()
        if body and method in ("POST", "PUT", "PATCH"):
            if isinstance(body, (dict, list)):
                kwargs["json"] = body
            else:
                kwargs["data"] = str(body)

        start = time.monotonic()
        start_wall = time.time()

        try:
            async with session.request(method, url, **kwargs) as resp:
                resp_body = await resp.text()
                duration = (time.monotonic() - start) * 1000

                try:
                    resp_json = json.loads(resp_body)
                except (json.JSONDecodeError, ValueError):
                    resp_json = resp_body

                resp_headers = {k: v for k, v in resp.headers.items()}

                a_passed = 0
                a_failed = 0
                for assertion in self.config.assertions:
                    passed = evaluate_assertion(
                        assertion, resp.status, duration, resp_json, resp_headers
                    )
                    if passed:
                        a_passed += 1
                        self.assertion_counters[assertion.id]["passed"] += 1
                    else:
                        a_failed += 1
                        self.assertion_counters[assertion.id]["failed"] += 1

                success = 200 <= resp.status < 400 and a_failed == 0

                result = RequestResult(
                    index=index, status_code=resp.status, duration=duration,
                    timestamp=start_wall, success=success, size=len(resp_body),
                    assertions_passed=a_passed, assertions_failed=a_failed,
                )

                if not is_warm_up:
                    self.results.append(result)
                    key = str(resp.status)
                    self.status_codes[key] = self.status_codes.get(key, 0) + 1
                    self.waterfall.append(WaterfallEntry(
                        index=index,
                        start_offset=(start - self.start_time) * 1000,
                        duration=duration,
                        status_code=resp.status,
                        success=success,
                    ))

        except Exception as exc:
            duration = (time.monotonic() - start) * 1000
            error_msg = f"{type(exc).__name__}: {exc}"
            code = getattr(exc, "errno", None) or type(exc).__name__

            result = RequestResult(
                index=index, status_code=0, duration=duration,
                timestamp=start_wall, success=False, error=error_msg,
            )
            if not is_warm_up:
                self.results.append(result)
                self.errors.append({"index": index, "message": error_msg, "code": str(code)})
                self.status_codes["error"] = self.status_codes.get("error", 0) + 1
                self.waterfall.append(WaterfallEntry(
                    index=index,
                    start_offset=(start - self.start_time) * 1000,
                    duration=duration, status_code=0, success=False,
                ))

    async def _send_scenario(
        self, session: aiohttp.ClientSession, index: int, is_warm_up: bool,
    ):
        local_vars = dict(self.env_vars)
        total_duration = 0.0
        overall_success = True

        for si, step in enumerate(self.config.scenario):
            if self.aborted:
                break
            if step.delayBefore > 0:
                await asyncio.sleep(step.delayBefore / 1000)

            self.requests_sent += 1
            url = interpolate(step.url, local_vars)
            headers = {
                interpolate(k, local_vars): interpolate(v, local_vars)
                for k, v in step.headers.items()
            }
            body = interpolate_obj(step.body, local_vars)

            auth_obj, extra_headers, params = self._build_auth()
            headers.update(extra_headers)

            kwargs: dict[str, Any] = {"headers": headers, "params": params}
            if auth_obj:
                kwargs["auth"] = auth_obj
            method = step.method.upper()
            if body and method in ("POST", "PUT", "PATCH"):
                if isinstance(body, (dict, list)):
                    kwargs["json"] = body
                else:
                    kwargs["data"] = str(body)

            start = time.monotonic()
            try:
                async with session.request(method, url, **kwargs) as resp:
                    resp_body = await resp.text()
                    duration = (time.monotonic() - start) * 1000
                    total_duration += duration

                    try:
                        resp_json = json.loads(resp_body)
                    except (json.JSONDecodeError, ValueError):
                        resp_json = resp_body

                    resp_headers = {k: v for k, v in resp.headers.items()}

                    for ext in step.extractors:
                        try:
                            if ext.source == "body":
                                val = get_json_path(resp_json, ext.path)
                                if val is not None:
                                    local_vars[ext.name] = str(val)
                            elif ext.source == "header":
                                hval = next(
                                    (v for k, v in resp_headers.items() if k.lower() == ext.path.lower()),
                                    None,
                                )
                                if hval:
                                    local_vars[ext.name] = hval
                            elif ext.source == "status":
                                local_vars[ext.name] = str(resp.status)
                        except Exception:
                            pass

                    step_fail = 0
                    for assertion in step.assertions:
                        if not evaluate_assertion(assertion, resp.status, duration, resp_json, resp_headers):
                            step_fail += 1

                    step_success = 200 <= resp.status < 400 and step_fail == 0
                    if not step_success:
                        overall_success = False

                    if not is_warm_up:
                        step_key = step.name or f"Step {si + 1}"
                        sr = RequestResult(
                            index=index * 1000 + si, status_code=resp.status,
                            duration=duration, timestamp=time.time(),
                            success=step_success, size=len(resp_body),
                            step_index=si, step_name=step_key,
                        )
                        self.step_results.setdefault(step_key, []).append(sr)
                        key = str(resp.status)
                        self.status_codes[key] = self.status_codes.get(key, 0) + 1
                        self.waterfall.append(WaterfallEntry(
                            index=index * 1000 + si,
                            start_offset=(start - self.start_time) * 1000,
                            duration=duration, status_code=resp.status,
                            success=step_success, step_name=step_key,
                        ))

            except Exception as exc:
                duration = (time.monotonic() - start) * 1000
                total_duration += duration
                overall_success = False
                if not is_warm_up:
                    self.errors.append({
                        "index": index * 1000 + si,
                        "message": str(exc),
                        "code": type(exc).__name__,
                    })
                    self.status_codes["error"] = self.status_codes.get("error", 0) + 1

        agg = RequestResult(
            index=index, status_code=200 if overall_success else 500,
            duration=total_duration, timestamp=time.time(),
            success=overall_success,
        )
        if not is_warm_up:
            self.results.append(agg)

    def _build_auth(self) -> tuple[Optional[BasicAuth], dict[str, str], dict[str, str]]:
        auth = self.config.auth
        headers: dict[str, str] = {}
        params: dict[str, str] = {}
        basic_auth = None

        if auth.type == "bearer" and auth.bearer:
            headers["Authorization"] = f"Bearer {auth.bearer.token}"
        elif auth.type == "basic" and auth.basic:
            basic_auth = BasicAuth(auth.basic.username, auth.basic.password)
        elif auth.type == "apikey" and auth.apikey:
            if auth.apikey.location == "header":
                headers[auth.apikey.key] = auth.apikey.value
            else:
                params[auth.apikey.key] = auth.apikey.value

        return basic_auth, headers, params

    async def _emit_metrics_loop(self):
        while True:
            await asyncio.sleep(0.5)
            if not self.results:
                continue
            metrics = self._build_live_metrics()
            if self._on_metrics:
                await self._on_metrics(metrics)

    def _build_live_metrics(self) -> dict:
        elapsed = time.monotonic() - self.start_time
        times = [r.duration for r in self.results]
        successful = sum(1 for r in self.results if r.success)
        failed = len(self.results) - successful
        total_a = sum(r.assertions_passed + r.assertions_failed for r in self.results)
        passed_a = sum(r.assertions_passed for r in self.results)

        return {
            "timestamp": time.time() * 1000,
            "elapsed": round(elapsed, 1),
            "requestsSent": self.requests_sent,
            "completed": len(self.results),
            "successful": successful,
            "failed": failed,
            "errorRate": round((failed / len(self.results)) * 100, 2) if self.results else 0,
            "throughput": round(len(self.results) / elapsed, 2) if elapsed > 0 else 0,
            "avgResponseTime": round(sum(times) / len(times)) if times else 0,
            "minResponseTime": round(min(times)) if times else 0,
            "maxResponseTime": round(max(times)) if times else 0,
            "statusCodes": dict(self.status_codes),
            "assertionsPassRate": round((passed_a / total_a) * 100, 2) if total_a > 0 else None,
        }

    def _compute_final(self) -> dict:
        elapsed = time.monotonic() - self.start_time
        times = sorted(r.duration for r in self.results)
        successful = sum(1 for r in self.results if r.success)
        failed = len(self.results) - successful
        total = len(self.results)

        error_rate = round((failed / total) * 100, 2) if total > 0 else 0
        throughput = round(total / elapsed, 2) if elapsed > 0 else 0
        avg_rt = round(sum(times) / len(times)) if times else 0

        rt = {
            "min": round(times[0]) if times else 0,
            "max": round(times[-1]) if times else 0,
            "avg": avg_rt,
            "median": round(percentile(times, 50)),
            "p75": round(percentile(times, 75)),
            "p90": round(percentile(times, 90)),
            "p95": round(percentile(times, 95)),
            "p99": round(percentile(times, 99)),
        }

        rating = self._rate(avg_rt, rt["p95"], error_rate)

        sla_result = self._evaluate_sla(rt, error_rate, throughput)

        assertion_results = []
        for a in self.config.assertions:
            c = self.assertion_counters[a.id]
            t = c["passed"] + c["failed"]
            assertion_results.append({
                "assertion": a.model_dump(),
                "passed": c["passed"],
                "failed": c["failed"],
                "passRate": round((c["passed"] / t) * 100, 2) if t > 0 else 100,
            })

        # Step metrics
        step_metrics = None
        if self.step_results:
            step_metrics = {}
            for name, results in self.step_results.items():
                s = sum(1 for r in results if r.success)
                f = len(results) - s
                step_metrics[name] = {
                    "count": len(results),
                    "avgResponseTime": round(sum(r.duration for r in results) / len(results)) if results else 0,
                    "errorRate": round((f / len(results)) * 100, 2) if results else 0,
                }

        bottlenecks = self._detect_bottlenecks(rt, error_rate, throughput, times)
        wf = self.waterfall
        if len(wf) > 2000:
            step = math.ceil(len(wf) / 2000)
            wf = [w for i, w in enumerate(wf) if i % step == 0]

        return {
            "config": self.config.model_dump(),
            "startTime": self.start_time * 1000,
            "endTime": time.time() * 1000,
            "duration": round(elapsed, 2),
            "totalRequests": total,
            "successful": successful,
            "failed": failed,
            "errorRate": error_rate,
            "throughput": throughput,
            "responseTimes": rt,
            "statusCodes": dict(self.status_codes),
            "errors": self.errors[:50],
            "rating": rating,
            "bottlenecks": bottlenecks,
            "assertionResults": assertion_results,
            "slaResult": sla_result,
            "waterfall": [
                {"index": w.index, "startOffset": round(w.start_offset, 1),
                 "duration": round(w.duration, 1), "statusCode": w.status_code,
                 "success": w.success, "stepName": w.step_name}
                for w in wf
            ],
            "latencyHistogram": build_histogram(times),
            "stepMetrics": step_metrics,
            "warmUpExcluded": self.warm_up_count,
        }

    def _rate(self, avg: float, p95: float, error_rate: float) -> dict:
        if error_rate > 20:
            return {"grade": "Failed", "score": 1, "color": "#ef4444", "description": "Endpoint is unreliable under this load."}
        if error_rate > 10:
            return {"grade": "Failed", "score": 2, "color": "#ef4444", "description": "High error rate indicates the endpoint cannot handle this load."}
        if error_rate > 5:
            return {"grade": "Poor", "score": 3, "color": "#f97316", "description": "Significant error rate. The endpoint struggles under this load."}
        if avg < 200 and p95 < 500 and error_rate < 1:
            return {"grade": "Excellent", "score": 5, "color": "#22c55e", "description": "Fast response times with minimal errors. Excellent performance."}
        if avg < 500 and p95 < 1000 and error_rate < 2:
            return {"grade": "Good", "score": 4, "color": "#84cc16", "description": "Acceptable response times. The endpoint handles this load well."}
        if avg < 1000 and error_rate < 5:
            return {"grade": "Moderate", "score": 3, "color": "#eab308", "description": "Response times are noticeable. Consider optimization."}
        if avg < 2000:
            return {"grade": "Poor", "score": 2, "color": "#f97316", "description": "Slow response times. The endpoint needs optimization."}
        return {"grade": "Failed", "score": 1, "color": "#ef4444", "description": "Very slow response times. The endpoint cannot handle this load."}

    def _evaluate_sla(self, rt: dict, error_rate: float, throughput: float) -> dict | None:
        sla = self.config.sla
        checks = []
        if sla.maxAvgResponseTime is not None:
            checks.append({"name": "Avg Response Time", "target": f"< {sla.maxAvgResponseTime}ms", "actual": f"{rt['avg']}ms", "passed": rt["avg"] <= sla.maxAvgResponseTime})
        if sla.maxP95ResponseTime is not None:
            checks.append({"name": "P95 Response Time", "target": f"< {sla.maxP95ResponseTime}ms", "actual": f"{rt['p95']}ms", "passed": rt["p95"] <= sla.maxP95ResponseTime})
        if sla.maxP99ResponseTime is not None:
            checks.append({"name": "P99 Response Time", "target": f"< {sla.maxP99ResponseTime}ms", "actual": f"{rt['p99']}ms", "passed": rt["p99"] <= sla.maxP99ResponseTime})
        if sla.maxErrorRate is not None:
            checks.append({"name": "Error Rate", "target": f"< {sla.maxErrorRate}%", "actual": f"{error_rate}%", "passed": error_rate <= sla.maxErrorRate})
        if sla.minThroughput is not None:
            checks.append({"name": "Throughput", "target": f"> {sla.minThroughput} req/s", "actual": f"{throughput} req/s", "passed": throughput >= sla.minThroughput})
        if sla.maxResponseTime is not None:
            checks.append({"name": "Max Response Time", "target": f"< {sla.maxResponseTime}ms", "actual": f"{rt['max']}ms", "passed": rt["max"] <= sla.maxResponseTime})
        if not checks:
            return None
        return {"passed": all(c["passed"] for c in checks), "checks": checks}

    def _detect_bottlenecks(self, rt: dict, error_rate: float, throughput: float, times: list[float]) -> list[str]:
        hints = []
        if rt["p99"] > rt["avg"] * 3 and len(times) > 10:
            hints.append("High tail latency (p99 is 3x+ average). Possible resource contention or intermittent slowness.")
        if error_rate > 10:
            hints.append(f"High error rate ({error_rate}%). Server may be overwhelmed or rate-limiting.")
        if rt["max"] > self.config.timeout * 0.8:
            hints.append("Requests approaching timeout. Increase timeout or reduce concurrency.")
        if throughput < self.config.concurrency * 0.5 and len(times) > 10:
            hints.append("Throughput well below concurrency level. Server is the bottleneck.")
        if rt["avg"] > 1000:
            hints.append("Average response time > 1s. Endpoint needs optimization.")
        if rt["p95"] > 2000:
            hints.append("p95 > 2s. Most users will experience poor performance.")
        if rt["p90"] > rt["avg"] * 2 and len(times) > 20:
            hints.append("High variance (p90 is 2x average). Investigate outlier requests.")
        if not hints:
            hints.append("No significant bottlenecks detected. The endpoint handled the load well.")
        return hints
