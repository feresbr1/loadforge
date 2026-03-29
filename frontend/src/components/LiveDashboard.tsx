import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area } from 'recharts';
import type { LiveMetrics } from '../types.ts';

interface Props { metrics: LiveMetrics[]; onAbort: () => void; }

export default function LiveDashboard({ metrics, onAbort }: Props) {
  const latest = metrics[metrics.length - 1];
  const chartData = metrics.map((m) => ({
    time: m.elapsed, rps: m.throughput, avgResponse: m.avgResponseTime,
    errorRate: m.errorRate, completed: m.completed,
  }));

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative w-5 h-5 flex items-center justify-center">
            <span className="absolute w-3 h-3 rounded-full" style={{ background: 'var(--success)', animation: 'pulse-ring 1.5s ease-out infinite' }} />
            <span className="w-2 h-2 rounded-full" style={{ background: 'var(--success)' }} />
          </div>
          <div>
            <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Test in Progress</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {latest ? `${latest.elapsed}s elapsed \u00b7 ${latest.completed} completed` : 'Initializing\u2026'}
            </p>
          </div>
        </div>
        <button onClick={onAbort} className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all" style={{ background: 'rgba(239,68,68,0.1)', color: '#f87171', border: '1px solid rgba(239,68,68,0.2)' }}>
          Abort
        </button>
      </div>

      {latest && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 stagger-children">
          <Stat label="Sent" value={latest.requestsSent} />
          <Stat label="Throughput" value={`${latest.throughput}/s`} color="var(--accent-hover)" />
          <Stat label="Avg Latency" value={`${latest.avgResponseTime}ms`} color="#fbbf24" />
          <Stat label="Errors" value={`${latest.errorRate}%`} color={latest.errorRate > 5 ? '#f87171' : 'var(--success)'} />
          {latest.assertionsPassRate != null && (
            <Stat label="Assertions" value={`${latest.assertionsPassRate}%`} color={latest.assertionsPassRate >= 95 ? 'var(--success)' : '#fbbf24'} />
          )}
        </div>
      )}
      {latest && Object.keys(latest.statusCodes).length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(latest.statusCodes).map(([code, count]) => (
            <span key={code} className="badge" style={{
              background: code.startsWith('2') ? 'rgba(16,185,129,0.1)' : code.startsWith('4') ? 'rgba(245,158,11,0.1)' : 'rgba(239,68,68,0.1)',
              color: code.startsWith('2') ? '#34d399' : code.startsWith('4') ? '#fbbf24' : '#f87171',
            }}>
              {code}: {count}
            </span>
          ))}
        </div>
      )}

      {chartData.length > 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 stagger-children">
          <MiniChart title="Throughput" suffix="/s">
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="time" stroke="#555770" tick={{ fontSize: 10 }} />
                <YAxis stroke="#555770" tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', fontSize: '12px', color: '#e8eaed' }} />
                <Area type="monotone" dataKey="rps" stroke="#6366f1" fill="url(#gradAccent)" strokeWidth={1.5} />
                <defs><linearGradient id="gradAccent" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity={0.2}/><stop offset="100%" stopColor="#6366f1" stopOpacity={0}/></linearGradient></defs>
              </AreaChart>
            </ResponsiveContainer>
          </MiniChart>

          <MiniChart title="Response Time" suffix="ms">
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="time" stroke="#555770" tick={{ fontSize: 10 }} />
                <YAxis stroke="#555770" tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', fontSize: '12px', color: '#e8eaed' }} />
                <Line type="monotone" dataKey="avgResponse" stroke="#fbbf24" strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </MiniChart>

          <MiniChart title="Error Rate" suffix="%">
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="time" stroke="#555770" tick={{ fontSize: 10 }} />
                <YAxis stroke="#555770" tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', fontSize: '12px', color: '#e8eaed' }} />
                <Area type="monotone" dataKey="errorRate" stroke="#ef4444" fill="url(#gradDanger)" strokeWidth={1.5} />
                <defs><linearGradient id="gradDanger" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ef4444" stopOpacity={0.15}/><stop offset="100%" stopColor="#ef4444" stopOpacity={0}/></linearGradient></defs>
              </AreaChart>
            </ResponsiveContainer>
          </MiniChart>

          <MiniChart title="Completed" suffix="">
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="time" stroke="#555770" tick={{ fontSize: 10 }} />
                <YAxis stroke="#555770" tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', fontSize: '12px', color: '#e8eaed' }} />
                <Area type="monotone" dataKey="completed" stroke="#10b981" fill="url(#gradSuccess)" strokeWidth={1.5} />
                <defs><linearGradient id="gradSuccess" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity={0.15}/><stop offset="100%" stopColor="#10b981" stopOpacity={0}/></linearGradient></defs>
              </AreaChart>
            </ResponsiveContainer>
          </MiniChart>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div className="stat-card">
      <p className="stat-label">{label}</p>
      <p className="stat-value" style={{ color: color || 'var(--text-primary)' }}>{value}</p>
    </div>
  );
}

function MiniChart({ title, children }: { title: string; suffix?: string; children: React.ReactNode }) {
  return (
    <div className="card !p-4">
      <p className="section-label mb-3">{title}</p>
      {children}
    </div>
  );
}
