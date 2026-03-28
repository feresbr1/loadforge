import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { stressRoutes } from './routes/stress.ts';
import { historyRoutes } from './routes/history.ts';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

let activeTests = 0;
const MAX_CONCURRENT_TESTS = 5;

app.use('/api/stress', (req: Request & { decrementActiveTests?: () => void }, res: Response, next: NextFunction) => {
  if (req.method === 'POST' && req.path === '/start') {
    if (activeTests >= MAX_CONCURRENT_TESTS) {
      res.status(429).json({
        error: `Too many active tests. Maximum ${MAX_CONCURRENT_TESTS} concurrent tests allowed.`,
      });
      return;
    }
    activeTests++;
    req.decrementActiveTests = () => { activeTests = Math.max(0, activeTests - 1); };
  }
  next();
});

app.use('/api/stress', stressRoutes);
app.use('/api/history', historyRoutes);

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', activeTests });
});

app.listen(PORT, () => {
  console.log(`Loadforge server running on http://localhost:${PORT}`);
});
