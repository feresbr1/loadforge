import type { AuthConfig, AuthType } from '../types.ts';

interface Props { auth: AuthConfig; onChange: (auth: AuthConfig) => void; }

const TYPES: { value: AuthType; label: string; icon: string }[] = [
  { value: 'none', label: 'None', icon: '---' },
  { value: 'bearer', label: 'Bearer', icon: 'BT' },
  { value: 'basic', label: 'Basic', icon: 'BA' },
  { value: 'apikey', label: 'API Key', icon: 'AK' },
];

export default function AuthPanel({ auth, onChange }: Props) {
  return (
    <div className="space-y-4">
      <div className="flex gap-1.5">
        {TYPES.map(t => (
          <button key={t.value} type="button" onClick={() => onChange({ ...auth, type: t.value })}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-150"
            style={{
              background: auth.type === t.value ? 'var(--accent-glow)' : 'var(--bg-raised)',
              border: `1px solid ${auth.type === t.value ? 'var(--border-active)' : 'var(--border-subtle)'}`,
              color: auth.type === t.value ? 'var(--accent-hover)' : 'var(--text-muted)',
            }}>
            <span className="font-mono text-[10px] opacity-60">{t.icon}</span> {t.label}
          </button>
        ))}
      </div>

      {auth.type === 'bearer' && (
        <div>
          <p className="section-label mb-1.5">Token</p>
          <input type="text" value={auth.bearer?.token || ''} onChange={e => onChange({ ...auth, bearer: { token: e.target.value } })}
            placeholder="eyJhbGciOi..." className="input-field w-full font-mono text-xs" />
        </div>
      )}

      {auth.type === 'basic' && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="section-label mb-1.5">Username</p>
            <input type="text" value={auth.basic?.username || ''} onChange={e => onChange({ ...auth, basic: { username: e.target.value, password: auth.basic?.password || '' } })}
              className="input-field w-full text-xs" />
          </div>
          <div>
            <p className="section-label mb-1.5">Password</p>
            <input type="password" value={auth.basic?.password || ''} onChange={e => onChange({ ...auth, basic: { username: auth.basic?.username || '', password: e.target.value } })}
              className="input-field w-full text-xs" />
          </div>
        </div>
      )}

      {auth.type === 'apikey' && (
        <div className="grid grid-cols-[1fr_1fr_100px] gap-3">
          <div>
            <p className="section-label mb-1.5">Key</p>
            <input type="text" value={auth.apikey?.key || ''} onChange={e => onChange({ ...auth, apikey: { key: e.target.value, value: auth.apikey?.value || '', in: auth.apikey?.in || 'header' } })}
              placeholder="X-API-Key" className="input-field w-full text-xs font-mono" />
          </div>
          <div>
            <p className="section-label mb-1.5">Value</p>
            <input type="text" value={auth.apikey?.value || ''} onChange={e => onChange({ ...auth, apikey: { key: auth.apikey?.key || '', value: e.target.value, in: auth.apikey?.in || 'header' } })}
              className="input-field w-full text-xs font-mono" />
          </div>
          <div>
            <p className="section-label mb-1.5">In</p>
            <select value={auth.apikey?.in || 'header'} onChange={e => onChange({ ...auth, apikey: { key: auth.apikey?.key || '', value: auth.apikey?.value || '', in: e.target.value as 'header' | 'query' } })}
              className="input-field w-full text-xs">
              <option value="header">Header</option>
              <option value="query">Query</option>
            </select>
          </div>
        </div>
      )}
    </div>
  );
}
