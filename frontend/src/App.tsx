import { useState, useCallback } from 'react';
import ConfigForm from './components/ConfigForm.tsx';
import LiveDashboard from './components/LiveDashboard.tsx';
import FinalReport from './components/FinalReport.tsx';
import TestHistory from './components/TestHistory.tsx';
import Header from './components/Header.tsx';
import type { StressConfig, LiveMetrics, FinalResult, SSEEvent } from './types.ts';

enum View { CONFIG = 'config', RUNNING = 'running', REPORT = 'report', HISTORY = 'history' }

export default function App() {
  const [view, setView] = useState<View>(View.CONFIG);
  const [liveMetrics, setLiveMetrics] = useState<LiveMetrics[]>([]);
  const [finalResult, setFinalResult] = useState<FinalResult | null>(null);
  const [testId, setTestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleStartTest = useCallback((config: StressConfig) => {
    setLiveMetrics([]);
    setFinalResult(null);
    setError(null);
    setView(View.RUNNING);

    fetch('/api/stress/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    }).then(async (response) => {
      if (!response.ok) {
        try {
          const err = await response.json();
          setError(err.errors?.join(', ') || err.error || 'Failed to start test');
        } catch {
          setError(`Server returned ${response.status}`);
        }
        setView(View.CONFIG);
        return;
      }

      const reader = response.body!.getReader();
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
            const event: SSEEvent = JSON.parse(line.slice(6));

            if (event.type === 'started') {
              setTestId(event.testId);
            } else if (event.type === 'metrics' && event.metrics) {
              setLiveMetrics(prev => [...prev, event.metrics!]);
            } else if (event.type === 'completed' && event.result) {
              setFinalResult(event.result);
              setView(View.REPORT);
            } else if (event.type === 'error') {
              setError(event.error || 'Unknown error');
              setView(View.CONFIG);
            }
          } catch {  }
        }
      }
    }).catch((err: Error) => {
      if (err.name !== 'AbortError') {
        setError(err.message);
        setView(View.CONFIG);
      }
    });
  }, []);

  const handleAbort = useCallback(async () => {
    if (testId) {
      await fetch(`/api/stress/abort/${testId}`, { method: 'POST' }).catch(() => {});
    }
    setView(View.CONFIG);
  }, [testId]);

  const handleViewHistory = useCallback((result: FinalResult) => {
    setFinalResult(result);
    setView(View.REPORT);
  }, []);

  return (
    <div className="min-h-screen">
      <Header view={view} onNavigate={setView} views={View} />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {error && (
          <div className="mb-4 px-4 py-3 rounded-lg flex items-start gap-3 animate-slide-up" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0 mt-0.5"><circle cx="8" cy="8" r="6.5" stroke="#f87171" strokeWidth="1.2"/><path d="M8 5v3.5M8 10.5v.5" stroke="#f87171" strokeWidth="1.2" strokeLinecap="round"/></svg>
            <p className="flex-1 text-xs" style={{ color: '#fca5a5' }}>{error}</p>
            <button onClick={() => setError(null)} className="shrink-0 text-sm" style={{ color: '#f87171' }}>&times;</button>
          </div>
        )}

        {view === View.CONFIG && <ConfigForm onStart={handleStartTest} />}
        {view === View.RUNNING && <LiveDashboard metrics={liveMetrics} onAbort={handleAbort} />}
        {view === View.REPORT && finalResult && <FinalReport result={finalResult} onBack={() => setView(View.CONFIG)} />}
        {view === View.HISTORY && <TestHistory onView={handleViewHistory} onBack={() => setView(View.CONFIG)} />}
      </main>
    </div>
  );
}
