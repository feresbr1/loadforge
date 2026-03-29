import { useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, ScatterChart, Scatter, ZAxis,
} from 'recharts';
import type { FinalResult } from '../types.ts';

interface Props { result: FinalResult; onBack: () => void; }
type Tab = 'overview' | 'assertions' | 'sla' | 'waterfall' | 'steps' | 'errors';

const GRADE_CONFIG: Record<string, { bg: string; border: string; text: string }> = {
  Excellent: { bg: 'rgba(16,185,129,0.08)', border: 'rgba(16,185,129,0.25)', text: '#34d399' },
  Good:      { bg: 'rgba(132,204,22,0.08)', border: 'rgba(132,204,22,0.25)', text: '#a3e635' },
  Moderate:  { bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)', text: '#fbbf24' },
  Poor:      { bg: 'rgba(249,115,22,0.08)', border: 'rgba(249,115,22,0.25)', text: '#fb923c' },
  Failed:    { bg: 'rgba(239,68,68,0.08)', border: 'rgba(239,68,68,0.25)', text: '#f87171' },
};

export default function FinalReport({ result: raw, onBack }: Props) {
  const [activeTab, setActiveTab] = useState<Tab>('overview');

  const defaultRT = { min: 0, max: 0, avg: 0, median: 0, p75: 0, p90: 0, p95: 0, p99: 0 };
  const result: FinalResult = {
    ...raw,
    assertionResults: raw.assertionResults ?? [],
    slaResult: raw.slaResult ?? null,
    waterfall: raw.waterfall ?? [],
    latencyHistogram: raw.latencyHistogram ?? [],
    stepMetrics: raw.stepMetrics ?? undefined,
    warmUpExcluded: raw.warmUpExcluded ?? 0,
    responseTimes: Object.assign(defaultRT, raw.responseTimes),
  };

  const { responseTimes: rt, rating, statusCodes, bottlenecks, config } = result;
  const gc = GRADE_CONFIG[rating.grade] || GRADE_CONFIG.Failed;

  const percentiles = [
    { name: 'Min', value: rt.min, color: '#10b981' },
    { name: 'Avg', value: rt.avg, color: '#6366f1' },
    { name: 'Med', value: rt.median, color: '#8b5cf6' },
    { name: 'P75', value: rt.p75, color: '#a78bfa' },
    { name: 'P90', value: rt.p90, color: '#c084fc' },
    { name: 'P95', value: rt.p95, color: '#f59e0b' },
    { name: 'P99', value: rt.p99, color: '#f97316' },
    { name: 'Max', value: rt.max, color: '#ef4444' },
  ];

  const statusData = Object.entries(statusCodes).map(([code, count]) => ({
    name: code, value: count,
    fill: code.startsWith('2') ? '#10b981' : code.startsWith('3') ? '#6366f1' : code.startsWith('4') ? '#f59e0b' : '#ef4444',
  }));

  const histogramData = result.latencyHistogram.map(([label, count]) => ({ label, count }));

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'overview', label: 'Overview', show: true },
    { id: 'assertions', label: `Assertions (${result.assertionResults.length})`, show: result.assertionResults.length > 0 },
    { id: 'sla', label: 'SLA', show: result.slaResult !== null },
    { id: 'waterfall', label: 'Timeline', show: result.waterfall.length > 0 },
    { id: 'steps', label: 'Steps', show: !!result.stepMetrics },
    { id: 'errors', label: `Errors (${result.errors.length})`, show: result.errors.length > 0 },
  ];

  const handleSave = async () => {
    const name = prompt('Name:', `${config.method} ${config.url}`);
    if (!name) return;
    await fetch('/api/history', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...result, name }) });
  };

  const exportJSON = () => dl(new Blob([JSON.stringify(result, null, 2)]), `loadforge-${Date.now()}.json`);
  const exportCSV = () => {
    const rows = [
      'Metric,Value', `URL,${config.url}`, `Method,${config.method}`, `Requests,${result.totalRequests}`,
      `Successful,${result.successful}`, `Failed,${result.failed}`, `Error Rate,${result.errorRate}%`,
      `Throughput,${result.throughput} req/s`, `Avg,${rt.avg}ms`, `P95,${rt.p95}ms`, `P99,${rt.p99}ms`,
      `Max,${rt.max}ms`, `Rating,${rating.grade}`,
    ];
    dl(new Blob([rows.join('\n')]), `loadforge-${Date.now()}.csv`);
  };
  const exportPDF = async () => {
    const { default: jsPDF } = await import('jspdf');
    await import('jspdf-autotable');
    const doc = new jsPDF();
    doc.setFontSize(18); doc.setTextColor(99,102,241); doc.text('Loadforge Report', 105, 18, { align: 'center' });
    doc.setFontSize(12); doc.setTextColor(150); doc.text(`${rating.grade} - ${rating.description}`, 105, 26, { align: 'center' });
    (doc as any).autoTable({ startY: 34, head: [['Metric','Value']], body: percentiles.map(p => [p.name, `${p.value}ms`]), theme: 'grid', headStyles: { fillColor: [99,102,241] } });
    doc.save(`loadforge-${Date.now()}.pdf`);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="btn-secondary text-xs">&larr; Back</button>
        <div className="flex gap-1.5">
          <button onClick={handleSave} className="btn-secondary text-xs">Save</button>
          <button onClick={exportJSON} className="btn-secondary text-xs">JSON</button>
          <button onClick={exportCSV} className="btn-secondary text-xs">CSV</button>
          <button onClick={exportPDF} className="btn-secondary text-xs">PDF</button>
        </div>
      </div>

      <div className="rounded-xl p-6 text-center relative overflow-hidden" style={{ background: gc.bg, border: `1px solid ${gc.border}` }}>
        {result.warmUpExcluded > 0 && (
          <span className="absolute top-3 right-3 badge badge-info">{result.warmUpExcluded} warm-up excluded</span>
        )}
        <p className="section-label mb-1">Performance</p>
        <p className="text-4xl font-bold tracking-tight" style={{ color: gc.text }}>{rating.grade}</p>
        <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>{rating.description}</p>

        <div className="flex justify-center gap-1 mt-3">
          {[1,2,3,4,5].map(i => (
            <div key={i} className="w-6 h-1 rounded-full" style={{ background: i <= rating.score ? gc.text : 'rgba(255,255,255,0.06)' }} />
          ))}
        </div>

        {result.slaResult && (
          <div className={`inline-flex items-center gap-1.5 mt-4 badge ${result.slaResult.passed ? 'badge-success' : 'badge-danger'}`} style={{ padding: '4px 12px' }}>
            <span className={`w-1.5 h-1.5 rounded-full ${result.slaResult.passed ? 'bg-emerald-400' : 'bg-red-400'}`} />
            SLA {result.slaResult.passed ? 'Passed' : 'Failed'}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 stagger-children">
        <Stat label="Requests" value={result.totalRequests} />
        <Stat label="Success" value={result.successful} color="var(--success)" />
        <Stat label="Throughput" value={`${result.throughput}/s`} color="var(--accent-hover)" />
        <Stat label="Avg Latency" value={`${rt.avg}ms`} color="#fbbf24" />
      </div>

      <div className="flex gap-0 overflow-x-auto" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
        {tabs.filter(t => t.show).map(t => (
          <button key={t.id} className="tab-button" data-active={activeTab === t.id} onClick={() => setActiveTab(t.id)}>{t.label}</button>
        ))}
      </div>

      <div className="animate-slide-up">
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="card !p-4">
                <p className="section-label mb-3">Latency Percentiles</p>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={percentiles}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis dataKey="name" stroke="#555770" tick={{ fontSize: 10 }} />
                    <YAxis stroke="#555770" tick={{ fontSize: 10 }} />
                    <Tooltip content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0];
                      return (
                        <div style={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '8px 12px', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' }}>
                          <p style={{ color: '#8b8fa3', fontSize: '11px', marginBottom: '2px' }}>{d.payload.name}</p>
                          <p style={{ color: d.payload.color, fontSize: '13px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{d.value}ms</p>
                        </div>
                      );
                    }} />
                    <Bar dataKey="value" radius={[3,3,0,0]}>{percentiles.map((e,i) => <Cell key={i} fill={e.color} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {histogramData.length > 0 && (
                <div className="card !p-4">
                  <p className="section-label mb-3">Latency Distribution</p>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={histogramData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                      <XAxis dataKey="label" stroke="#555770" tick={{ fontSize: 9 }} angle={-25} textAnchor="end" height={50} />
                      <YAxis stroke="#555770" tick={{ fontSize: 10 }} />
                      <Tooltip content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0];
                        return (
                          <div style={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '8px 12px', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' }}>
                            <p style={{ color: '#8b8fa3', fontSize: '11px', marginBottom: '2px' }}>{d.payload.label}</p>
                            <p style={{ color: '#c4b5fd', fontSize: '13px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{d.value} requests</p>
                          </div>
                        );
                      }} />
                      <Bar dataKey="count" fill="#8b5cf6" radius={[3,3,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              <div className="card !p-4">
                <p className="section-label mb-3">Status Codes</p>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={statusData} cx="50%" cy="50%" outerRadius={80} innerRadius={40}
                      dataKey="value" paddingAngle={2}
                      label={({ cx, cy, midAngle, outerRadius, name, value }) => {
                        const rad = Math.PI / 180;
                        const r = outerRadius + 18;
                        const x = cx + r * Math.cos(-midAngle * rad);
                        const y = cy + r * Math.sin(-midAngle * rad);
                        return <text x={x} y={y} fill="#e8eaed" fontSize={11} fontWeight={500} textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central">{`${name}: ${value}`}</text>;
                      }}
                      labelLine={{ stroke: 'rgba(255,255,255,0.15)', strokeWidth: 1 }}
                    >
                      {statusData.map((e,i) => <Cell key={i} fill={e.fill} />)}
                    </Pie>
                    <Tooltip content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0];
                      return (
                        <div style={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '8px 12px', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' }}>
                          <p style={{ color: '#e8eaed', fontSize: '12px', fontWeight: 600 }}>
                            <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: d.payload.fill, marginRight: 6 }} />
                            {d.name}: {d.value}
                          </p>
                        </div>
                      );
                    }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="card !p-4">
                <p className="section-label mb-3">Response Times</p>
                <table className="w-full text-xs">
                  <tbody>
                    {percentiles.map(p => (
                      <tr key={p.name} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td className="py-1.5" style={{ color: 'var(--text-secondary)' }}>{p.name}</td>
                        <td className="py-1.5 text-right font-mono font-semibold" style={{ color: p.color }}>{p.value}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card !p-4">
              <p className="section-label mb-3">Analysis</p>
              <div className="space-y-2">
                {bottlenecks.map((h, i) => (
                  <p key={i} className="text-xs leading-relaxed flex gap-2" style={{ color: 'var(--text-secondary)' }}>
                    <span style={{ color: '#fbbf24' }} className="shrink-0">&bull;</span> {h}
                  </p>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'assertions' && (
          <div className="space-y-2">
            {result.assertionResults.map((ar, i) => {
              const ok = ar.passRate >= 95;
              return (
                <div key={i} className="card !p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                      {ar.assertion.target} <span style={{ color: 'var(--text-muted)' }}>{ar.assertion.operator}</span> <span style={{ color: 'var(--accent-hover)' }}>{String(ar.assertion.value)}</span>
                    </p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{ar.passed}/{ar.passed + ar.failed} passed</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-lg font-bold tabular-nums" style={{ color: ok ? 'var(--success)' : '#f87171' }}>{ar.passRate}%</p>
                    <div className="w-16 h-1 rounded-full mt-1" style={{ background: 'rgba(255,255,255,0.06)' }}>
                      <div className="h-full rounded-full" style={{ width: `${ar.passRate}%`, background: ok ? 'var(--success)' : '#ef4444' }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activeTab === 'sla' && result.slaResult && (
          <div className="space-y-2">
            <div className="text-center py-4">
              <p className="text-2xl font-bold" style={{ color: result.slaResult.passed ? 'var(--success)' : '#f87171' }}>
                {result.slaResult.passed ? 'SLA Passed' : 'SLA Failed'}
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                {result.slaResult.checks.filter(c => c.passed).length}/{result.slaResult.checks.length} checks passed
              </p>
            </div>
            {result.slaResult.checks.map((c, i) => (
              <div key={i} className="card !p-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{c.name}</p>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Target: {c.target}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums" style={{ color: c.passed ? 'var(--success)' : '#f87171' }}>{c.actual}</p>
                  <span className={`badge ${c.passed ? 'badge-success' : 'badge-danger'}`}>{c.passed ? 'pass' : 'fail'}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'waterfall' && (
          <div className="card !p-4">
            <p className="section-label mb-3">Request Timeline</p>
            <ResponsiveContainer width="100%" height={Math.min(500, Math.max(200, result.waterfall.length * 3 + 60))}>
              <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis type="number" dataKey="startOffset" name="Start" unit="ms" stroke="#555770" tick={{ fontSize: 10 }} />
                <YAxis type="number" dataKey="duration" name="Duration" unit="ms" stroke="#555770" tick={{ fontSize: 10 }} />
                <ZAxis range={[20, 20]} />
                <Tooltip contentStyle={{ background: '#111122', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', fontSize: '12px', color: '#e8eaed' }} />
                <Scatter data={result.waterfall.filter(w => w.success)} fill="#10b981" name="OK" />
                <Scatter data={result.waterfall.filter(w => !w.success)} fill="#ef4444" name="Fail" />
              </ScatterChart>
            </ResponsiveContainer>
            <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>X = request start offset, Y = duration. Green = success, Red = failure.</p>
          </div>
        )}

        {activeTab === 'steps' && result.stepMetrics && (
          <div className="space-y-2">
            {Object.entries(result.stepMetrics).map(([name, m]) => (
              <div key={name} className="card !p-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{name}</p>
                  <span className={`badge ${m.errorRate > 5 ? 'badge-danger' : 'badge-success'}`}>{m.errorRate}% errors</span>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div><p className="section-label">Count</p><p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{m.count}</p></div>
                  <div><p className="section-label">Avg</p><p className="text-sm font-bold" style={{ color: '#fbbf24' }}>{m.avgResponseTime}ms</p></div>
                  <div><p className="section-label">Errors</p><p className="text-sm font-bold" style={{ color: m.errorRate > 5 ? '#f87171' : 'var(--success)' }}>{m.errorRate}%</p></div>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'errors' && (
          <div className="space-y-1.5 max-h-96 overflow-y-auto">
            {result.errors.slice(0, 50).map((e, i) => (
              <div key={i} className="px-3 py-2 rounded-lg text-xs font-mono" style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.1)' }}>
                <span style={{ color: '#f87171' }}>#{e.index}</span>
                {e.code && <span className="ml-1.5" style={{ color: '#fb923c' }}>[{e.code}]</span>}
                <span className="ml-1.5" style={{ color: 'var(--text-secondary)' }}>{e.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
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

function dl(blob: Blob, name: string) {
  const u = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = u; a.download = name; a.click(); URL.revokeObjectURL(u);
}
