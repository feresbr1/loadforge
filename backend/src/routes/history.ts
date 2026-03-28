import { Router } from 'express';
import type { Request, Response } from 'express';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import type { FinalResult } from '../types/index.ts';

const router = Router();
const DATA_DIR = join(process.cwd(), 'data');
const HISTORY_FILE = join(DATA_DIR, 'history.json');

interface HistoryEntry extends FinalResult {
  id: string;
  savedAt: string;
  name: string;
}

async function ensureDataDir(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
}

async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    const data = await readFile(HISTORY_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

async function saveHistory(history: HistoryEntry[]): Promise<void> {
  await ensureDataDir();
  await writeFile(HISTORY_FILE, JSON.stringify(history, null, 2));
}

router.get('/', async (_req: Request, res: Response) => {
  const history = await loadHistory();
  res.json(history);
});

router.post('/', async (req: Request, res: Response) => {
  const result = req.body as FinalResult & { name?: string };
  if (!result || !result.config) {
    res.status(400).json({ error: 'Invalid test result' });
    return;
  }

  const history = await loadHistory();
  const entry: HistoryEntry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    savedAt: new Date().toISOString(),
    name: result.name || `Test ${history.length + 1}`,
    ...result,
  };

  history.unshift(entry);
  if (history.length > 100) history.length = 100;

  await saveHistory(history);
  res.status(201).json(entry);
});

router.delete('/:id', async (req: Request, res: Response) => {
  const history = await loadHistory();
  const filtered = history.filter(h => h.id !== req.params.id);
  if (filtered.length === history.length) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  await saveHistory(filtered);
  res.json({ message: 'Deleted' });
});

router.get('/export/:id', async (req: Request, res: Response) => {
  const history = await loadHistory();
  const entry = history.find(h => h.id === req.params.id);
  if (!entry) { res.status(404).json({ error: 'Not found' }); return; }

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="loadforge-${entry.id}.json"`);
  res.json(entry);
});

export { router as historyRoutes };
