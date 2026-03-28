import type { SLAThresholds } from '../types.ts';

interface Props { sla: SLAThresholds; onChange: (s: SLAThresholds) => void; }

const FIELDS: { key: keyof SLAThresholds; label: string; unit: string; ph: string }[] = [
  { key: 'maxAvgResponseTime', label: 'Max Avg Response', unit: 'ms', ph: '500' },
  { key: 'maxP95ResponseTime', label: 'Max P95 Response', unit: 'ms', ph: '1000' },
  { key: 'maxP99ResponseTime', label: 'Max P99 Response', unit: 'ms', ph: '2000' },
  { key: 'maxErrorRate', label: 'Max Error Rate', unit: '%', ph: '1' },
  { key: 'minThroughput', label: 'Min Throughput', unit: 'req/s', ph: '100' },
  { key: 'maxResponseTime', label: 'Max Response Time', unit: 'ms', ph: '5000' },
];

export default function SLAPanel({ sla, onChange }: Props) {
  return (
    <div className="space-y-3">
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Define pass/fail thresholds evaluated after the test.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {FIELDS.map(f => (
          <div key={f.key}>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-muted)' }}>
              {f.label} <span className="opacity-50">({f.unit})</span>
            </label>
            <input type="number" value={sla[f.key] ?? ''} onChange={e => onChange({ ...sla, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })}
              placeholder={f.ph} className="input-field w-full" min={0} />
          </div>
        ))}
      </div>
    </div>
  );
}
