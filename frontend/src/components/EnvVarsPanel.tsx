import type { EnvVariable } from '../types.ts';

interface Props { variables: EnvVariable[]; onChange: (v: EnvVariable[]) => void; }

export default function EnvVarsPanel({ variables, onChange }: Props) {
  const add = () => onChange([...variables, { key: '', value: '', enabled: true }]);
  const update = (i: number, field: keyof EnvVariable, val: string | boolean) => {
    const u = [...variables]; u[i] = { ...u[i], [field]: val }; onChange(u);
  };
  const remove = (i: number) => onChange(variables.filter((_, idx) => idx !== i));

  return (
    <div className="space-y-3">
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Use <code className="px-1 py-0.5 rounded text-[11px] font-mono" style={{ background: 'var(--bg-raised)' }}>{'{{name}}'}</code> in URLs, headers, and body.
      </p>

      {variables.map((v, i) => (
        <div key={i} className="flex items-center gap-2">
          <input type="checkbox" checked={v.enabled} onChange={e => update(i, 'enabled', e.target.checked)} className="shrink-0 accent-indigo-500 w-3.5 h-3.5" />
          <input value={v.key} onChange={e => update(i, 'key', e.target.value)} placeholder="KEY" className="input-field flex-1 font-mono text-xs" />
          <input value={v.value} onChange={e => update(i, 'value', e.target.value)} placeholder="value" className="input-field flex-1 text-xs" />
          <button type="button" onClick={() => remove(i)} className="text-sm px-1 transition-colors" style={{ color: 'var(--text-muted)' }}
            onMouseOver={e => { (e.currentTarget.style.color as any) = '#f87171'; }}
            onMouseOut={e => { (e.currentTarget.style.color as any) = 'var(--text-muted)'; }}>&times;</button>
        </div>
      ))}

      <button type="button" onClick={add} className="text-xs font-medium" style={{ color: 'var(--accent-hover)' }}>+ Add Variable</button>
    </div>
  );
}
