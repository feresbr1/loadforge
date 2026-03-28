import { Router } from 'express';
import type { Request, Response } from 'express';
import type { StressConfig, TestEntry } from '../types/index.ts';

const router = Router();
const tests = new Map<string, TestEntry>();

const PYTHON_WORKER_URL = process.env.WORKER_URL || 'http://localhost:3002';

function validateConfig(config: Partial<StressConfig>): string[] {
  const errors: string[] = [];
  const isScenario = config.scenario && config.scenario.length > 0;

  if (!isScenario) {
    if (!config.url) {
      errors.push('URL is required');
    } else {
      try { new URL(config.url); }
      catch { errors.push('Invalid URL format'); }
    }
    const validMethods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'];
    if (!validMethods.includes((config.method || 'GET').toUpperCase())) {
      errors.push('Invalid HTTP method');
    }
  } else {
    for (let i = 0; i < config.scenario!.length; i++) {
      const step = config.scenario![i];
      if (!step.url) errors.push(`Scenario step ${i + 1}: URL is required`);
      else { try { new URL(step.url); } catch { errors.push(`Scenario step ${i + 1}: Invalid URL`); } }
    }
  }

  const totalRequests = config.totalRequests || 100;
  if (!config.duration && (totalRequests < 1 || totalRequests > 50000)) {
    errors.push('Total requests must be between 1 and 50,000');
  }

  const concurrency = config.concurrency || 10;
  if (concurrency < 1 || concurrency > 500) {
    errors.push('Concurrency must be between 1 and 500');
  }

  if (config.duration && (config.duration < 0 || config.duration > 300)) {
    errors.push('Duration must be between 0 and 300 seconds');
  }

  return errors;
}

async function isPythonWorkerUp(): Promise<boolean> {
  try {
    const resp = await fetch(`${PYTHON_WORKER_URL}/health`, { signal: AbortSignal.timeout(2000) });
    return resp.ok;
  } catch {
    return false;
  }
}

router.post('/start', async (req: Request & { decrementActiveTests?: () => void }, res: Response) => {
  const config = req.body as Partial<StressConfig>;
  const validationErrors = validateConfig(config);

  if (validationErrors.length > 0) {
    req.decrementActiveTests?.();
    res.status(400).json({ errors: validationErrors });
    return;
  }

  const workerUp = await isPythonWorkerUp();
  if (!workerUp) {
    req.decrementActiveTests?.();
    res.status(503).json({
      error: 'Python stress worker is not running. Start it with: cd worker && python main.py',
    });
    return;
  }

  const isHighLoad = (config.totalRequests || 100) > 1000 || (config.concurrency || 10) > 100;

  const body = JSON.parse(JSON.stringify(config));
  if (body.auth?.apikey?.in) {
    body.auth.apikey.location = body.auth.apikey.in;
    delete body.auth.apikey.in;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  let currentTestId: string | null = null;
  let completed = false;

  res.on('close', () => {
    if (!completed && currentTestId) {
      fetch(`${PYTHON_WORKER_URL}/abort/${currentTestId}`, { method: 'POST' }).catch(() => {});
      const test = tests.get(currentTestId);
      if (test && test.status === 'running') {
        test.status = 'aborted';
      }
    }
    req.decrementActiveTests?.();
  });

  try {
    const workerResp = await fetch(`${PYTHON_WORKER_URL}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!workerResp.ok || !workerResp.body) {
      const errText = await workerResp.text();
      res.write(`data: ${JSON.stringify({ type: 'error', testId: 'none', error: `Worker error: ${errText}` })}\n\n`);
      res.end();
      return;
    }

    const reader = workerResp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;

        try {
          const event = JSON.parse(line.slice(6));

          if (event.type === 'started') {
            currentTestId = event.testId;
            tests.set(event.testId, {
              id: event.testId,
              config: config as StressConfig,
              status: 'running',
              engine: null,
              startTime: Date.now(),
              result: null,
            });
            res.write(`data: ${JSON.stringify({ ...event, isHighLoad })}\n\n`);
          } else if (event.type === 'completed') {
            completed = true;
            const test = tests.get(event.testId);
            if (test) {
              test.status = 'completed';
              test.result = event.result;
            }
            res.write(`${line}\n\n`);
            res.end();
          } else {
            res.write(`${line}\n\n`);
            if (event.type === 'error') {
              completed = true;
              res.end();
            }
          }
        } catch {}
      }
    }

    if (!completed) {
      res.end();
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.write(`data: ${JSON.stringify({ type: 'error', testId: currentTestId || 'none', error: msg })}\n\n`);
    res.end();
  }
});

router.post('/abort/:testId', async (req: Request, res: Response) => {
  const testId = req.params.testId;

  if (testId.startsWith('py-')) {
    try {
      const resp = await fetch(`${PYTHON_WORKER_URL}/abort/${testId}`, { method: 'POST' });
      const data = await resp.json() as Record<string, unknown>;
      const test = tests.get(testId);
      if (test) test.status = 'aborted';
      res.json(data);
      return;
    } catch {
      res.status(502).json({ error: 'Could not reach Python worker' });
      return;
    }
  }

  const test = tests.get(testId);
  if (!test) { res.status(404).json({ error: 'Test not found' }); return; }
  if (test.status !== 'running') { res.status(400).json({ error: 'Test is not running' }); return; }
  test.status = 'aborted';
  res.json({ message: 'Test aborted' });
});

router.get('/result/:testId', (req: Request, res: Response) => {
  const test = tests.get(req.params.testId);
  if (!test) { res.status(404).json({ error: 'Test not found' }); return; }
  if (!test.result) { res.status(400).json({ error: 'Test has no results yet' }); return; }
  res.json(test.result);
});

router.get('/tests', (_req: Request, res: Response) => {
  const list = [...tests.values()]
    .map(({ id, config, status, startTime }) => ({ id, url: config.url, status, startTime }))
    .sort((a, b) => b.startTime - a.startTime)
    .slice(0, 50);
  res.json(list);
});

export { router as stressRoutes };
