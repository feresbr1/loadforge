import { useState, useEffect } from 'react';
import type { FinalResult, HistoryEntry } from '../types.ts';

interface Props { onView: (r: FinalResult) => void; onBack: () => void; }

export default function TestHistory({ onView, onBack }: Props) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [compareIds, setCompareIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetch('/api/history').then(r => r.json()).then(d => { setHistory(d); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  const handleDelete = async (id: string) => {
    await fetch(`/api/history/${id}`, { method: 'DELETE' });
    setHistory(p => p.filter(h => h.id !== id));
  };

  const toggleCompare = (id: string) => {
    setCompareIds(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.size < 3 && n.add(id); return n; });
  };

  const cmp = history.filter(h => compareIds.has(h.id));

  if (loading) return <p className="text-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>Loading...</p>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="btn-secondary text-xs">&larr; Back</button>
        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Test History</p>
      </div>

      {cmp.length >= 2 && (
        <div className="card !p-4 animate-slide-up">
          <p className="section-label mb-3">Comparison</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <th className="text-left py-1.5 pr-4 font-medium" style={{ color: 'var(--text-muted)' }}>Metric</th>
                  {cmp.map(h => <th key={h.id} className="text-right py-1.5 px-2 font-medium max-w-[150px] truncate" style={{ color: 'var(--text-secondary)' }}>{h.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {([
                  ['Requests', (h: HistoryEntry) => String(h.totalRequests)],
                  ['Throughput', (h: HistoryEntry) => `${h.throughput}/s`],
                  ['Avg', (h: HistoryEntry) => `${h.responseTimes.avg}ms`],
                  ['P95', (h: HistoryEntry) => `${h.responseTimes.p95}ms`],
                  ['Errors', (h: HistoryEntry) => `${h.errorRate}%`],
                  ['Grade', (h: HistoryEntry) => h.rating.grade],
                ] as [string, (h: HistoryEntry) => string][]).map(([label, fn]) => (
                  <tr key={label} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td className="py-1.5 pr-4" style={{ color: 'var(--text-muted)' }}>{label}</td>
                    {cmp.map(h => <td key={h.id} className="py-1.5 px-2 text-right font-mono" style={{ color: 'var(--text-primary)' }}>{fn(h)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {history.length === 0 ? (
        <p className="text-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>No saved results yet.</p>
      ) : (
        <div className="space-y-1.5">
          {history.map(entry => (
            <div key={entry.id} className="card !p-3 flex items-center gap-3 group">
              <input type="checkbox" checked={compareIds.has(entry.id)} onChange={() => toggleCompare(entry.id)}
                className="shrink-0 accent-indigo-500 w-3.5 h-3.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>{entry.name}</p>
                <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {entry.config.method} {entry.config.url} &middot; {new Date(entry.savedAt).toLocaleDateString()}
                </p>
              </div>
              <span className="badge text-[10px] shrink-0" style={{ background: `${entry.rating.color}18`, color: entry.rating.color }}>{entry.rating.grade}</span>
              <span className="text-[11px] tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>{entry.throughput}/s</span>
              <button onClick={() => onView(entry)} className="text-xs font-medium shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: 'var(--accent-hover)' }}>View</button>
              <button onClick={() => handleDelete(entry.id)} className="text-xs shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: '#f87171' }}>Del</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
