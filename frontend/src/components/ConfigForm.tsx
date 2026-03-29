import { useState } from 'react';
import type { StressConfig, FormConfig, AuthConfig, Assertion, SLAThresholds, EnvVariable, ScenarioStep } from '../types.ts';
import AuthPanel from './AuthPanel.tsx';
import EnvVarsPanel from './EnvVarsPanel.tsx';
import AssertionsPanel from './AssertionsPanel.tsx';
import SLAPanel from './SLAPanel.tsx';
import ScenarioBuilder from './ScenarioBuilder.tsx';
import UrlAutocomplete, { saveUrlToHistory } from './UrlAutocomplete.tsx';

const DEFAULT_CONFIG: FormConfig = {
  url: '', method: 'GET', totalRequests: 100, concurrency: 10,
  rampUpTime: 0, duration: 0, requestDelay: 0, timeout: 30000,
  headers: [], body: '',
  auth: { type: 'none' }, assertions: [], sla: {},
  envVariables: [], warmUpRequests: 0, scenario: [], mode: 'single',
};

interface Preset { name: string; desc: string; totalRequests: number; concurrency: number; rampUpTime: number; duration?: number; }

const PRESETS: Preset[] = [
  { name: 'Quick', desc: '20 req / 5 conc', totalRequests: 20, concurrency: 5, rampUpTime: 0 },
  { name: 'Light', desc: '100 req / 10 conc', totalRequests: 100, concurrency: 10, rampUpTime: 2 },
  { name: 'Medium', desc: '500 req / 50 conc', totalRequests: 500, concurrency: 50, rampUpTime: 5 },
  { name: 'Heavy', desc: '2K req / 100 conc', totalRequests: 2000, concurrency: 100, rampUpTime: 10 },
  { name: 'Spike', desc: '1K req / 200 conc', totalRequests: 1000, concurrency: 200, rampUpTime: 0 },
  { name: 'Endurance', desc: '60s sustained', totalRequests: 0, concurrency: 20, rampUpTime: 5, duration: 60 },
];

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD'] as const;
const METHOD_COLORS: Record<string, string> = {
  GET: '#10b981', POST: '#6366f1', PUT: '#f59e0b', DELETE: '#ef4444', PATCH: '#8b5cf6', HEAD: '#64748b',
};

type ConfigTab = 'endpoint' | 'auth' | 'assertions' | 'sla' | 'env' | 'scenario';

interface Props { onStart: (config: StressConfig) => void; }
interface SavedConfig { name: string; config: FormConfig; }

const LAST_CONFIG_KEY = 'loadforge_last_config';

function loadLastConfig(): FormConfig {
  try {
    const saved = localStorage.getItem(LAST_CONFIG_KEY);
    if (saved) return { ...DEFAULT_CONFIG, ...JSON.parse(saved) };
  } catch { /* ignore */ }
  return DEFAULT_CONFIG;
}

export default function ConfigForm({ onStart }: Props) {
  const [config, setConfig] = useState<FormConfig>(loadLastConfig);
  const [activeTab, setActiveTab] = useState<ConfigTab>('endpoint');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmHighLoad, setConfirmHighLoad] = useState(false);
  const [savedConfigs, setSavedConfigs] = useState<SavedConfig[]>(() => {
    try { return JSON.parse(localStorage.getItem('loadforge_configs') || '[]'); } catch { return []; }
  });

  const update = <K extends keyof FormConfig>(field: K, value: FormConfig[K]) =>
    setConfig(prev => ({ ...prev, [field]: value }));

  const isHighLoad = config.totalRequests > 1000 || config.concurrency > 100;
  const isScenario = config.mode === 'scenario';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isHighLoad && !confirmHighLoad) { setConfirmHighLoad(true); return; }
    const headers: Record<string, string> = {};
    config.headers.forEach(h => { if (h.key && h.value) headers[h.key] = h.value; });
    let body: unknown = null;
    if (config.body && ['POST', 'PUT', 'PATCH'].includes(config.method)) {
      try { body = JSON.parse(config.body); } catch { body = config.body; }
    }
    onStart({
      url: isScenario ? (config.scenario[0]?.url || 'scenario') : config.url,
      method: isScenario ? 'SCENARIO' : config.method,
      headers, body,
      totalRequests: config.duration > 0 ? undefined : config.totalRequests,
      concurrency: config.concurrency, rampUpTime: config.rampUpTime,
      duration: config.duration, requestDelay: config.requestDelay, timeout: config.timeout,
      auth: config.auth, assertions: isScenario ? [] : config.assertions,
      sla: config.sla, envVariables: config.envVariables,
      warmUpRequests: config.warmUpRequests, scenario: isScenario ? config.scenario : [],
    } as StressConfig);
    setConfirmHighLoad(false);
    // Persist last config and URL history
    localStorage.setItem(LAST_CONFIG_KEY, JSON.stringify(config));
    if (!isScenario && config.url) saveUrlToHistory(config.url);
  };

  const applyPreset = (p: Preset) => {
    setConfig(prev => ({ ...prev, totalRequests: p.totalRequests, concurrency: p.concurrency, rampUpTime: p.rampUpTime, duration: p.duration || 0 }));
    setConfirmHighLoad(false);
  };

  const saveConfig = () => {
    const name = prompt('Configuration name:');
    if (!name) return;
    const configs = [...savedConfigs, { name, config: { ...config } }];
    localStorage.setItem('loadforge_configs', JSON.stringify(configs));
    setSavedConfigs(configs);
  };
  const loadConfig = (s: SavedConfig) => setConfig({ ...DEFAULT_CONFIG, ...s.config });
  const deleteConfig = (i: number) => {
    const c = savedConfigs.filter((_, idx) => idx !== i);
    localStorage.setItem('loadforge_configs', JSON.stringify(c));
    setSavedConfigs(c);
  };

  const addHeader = () => update('headers', [...config.headers, { key: '', value: '' }]);
  const updateHeader = (i: number, f: 'key' | 'value', v: string) => {
    const h = [...config.headers]; h[i] = { ...h[i], [f]: v }; update('headers', h);
  };
  const removeHeader = (i: number) => update('headers', config.headers.filter((_, idx) => idx !== i));

  const configTabs: { id: ConfigTab; label: string; count?: number }[] = [
    { id: 'endpoint', label: isScenario ? 'Scenario' : 'Request' },
    { id: 'auth', label: 'Auth', count: config.auth.type !== 'none' ? 1 : 0 },
    { id: 'assertions', label: 'Assertions', count: config.assertions.length },
    { id: 'sla', label: 'SLA', count: Object.values(config.sla).filter(v => v != null).length },
    { id: 'env', label: 'Variables', count: config.envVariables.length },
  ];

  return (
    <form onSubmit={handleSubmit} className="space-y-5 animate-fade-in">
      <div className="flex items-start gap-3 px-4 py-3 rounded-lg text-xs" style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.15)', color: '#d4a056' }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0 mt-0.5"><path d="M8 1.5l6.5 12H1.5L8 1.5z" stroke="currentColor" strokeWidth="1.2"/><path d="M8 6.5v3M8 11v.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
        Only test endpoints you own or have explicit permission to test.
      </div>

      <div className="flex items-center gap-2">
        <ModeButton active={!isScenario} onClick={() => update('mode', 'single')}>Single Endpoint</ModeButton>
        <ModeButton active={isScenario} onClick={() => { update('mode', 'scenario'); setActiveTab('endpoint'); }} accent>Multi-Step Scenario</ModeButton>
      </div>

      {/* Presets & Saved Configs */}
      <div className="card !p-4 space-y-4">
        <div>
          <p className="section-label mb-2">Load Presets</p>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map(p => (
              <button key={p.name} type="button" onClick={() => applyPreset(p)}
                className="group flex flex-col px-3 py-1.5 rounded-lg text-left transition-all duration-150"
                style={{ background: 'var(--bg-raised)', border: '1px solid var(--border-subtle)' }}
                onMouseOver={e => { (e.currentTarget.style.borderColor as any) = 'rgba(255,255,255,0.12)'; }}
                onMouseOut={e => { (e.currentTarget.style.borderColor as any) = 'var(--border-subtle)'; }}
              >
                <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{p.name}</span>
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{p.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {savedConfigs.length > 0 && (
          <div>
            <div className="divider !my-0 !mb-3" />
            <p className="section-label mb-2">Your Saved Configs</p>
            <div className="flex flex-wrap gap-1.5">
              {savedConfigs.map((s, i) => (
                <div key={i} className="group flex items-center rounded-lg overflow-hidden transition-all duration-150" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-default)' }}>
                  <button type="button" onClick={() => loadConfig(s)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium" style={{ color: 'var(--accent-hover)' }}>
                    <svg width="10" height="10" viewBox="0 0 16 16" fill="none" className="opacity-50"><path d="M2 2h12v12H2z" stroke="currentColor" strokeWidth="1.5"/><path d="M5 2v4h6V2" stroke="currentColor" strokeWidth="1.2"/></svg>
                    {s.name}
                  </button>
                  <button type="button" onClick={() => deleteConfig(i)} className="px-2 py-1.5 text-xs opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: 'var(--text-muted)' }}
                    onMouseOver={e => { (e.currentTarget.style.color as any) = '#f87171'; }}
                    onMouseOut={e => { (e.currentTarget.style.color as any) = 'var(--text-muted)'; }}
                  >&times;</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl overflow-hidden" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', boxShadow: 'var(--surface-glow)' }}>
        <div className="flex overflow-x-auto" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          {configTabs.map(tab => (
            <button key={tab.id} type="button"
              className="tab-button flex items-center gap-1.5"
              data-active={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
              {(tab.count ?? 0) > 0 && (
                <span className="text-[10px] font-semibold px-1.5 py-px rounded-full" style={{ background: 'var(--accent-glow)', color: 'var(--accent-hover)' }}>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="p-5">
          {activeTab === 'endpoint' && !isScenario && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <div className="relative">
                  <select value={config.method} onChange={e => update('method', e.target.value)}
                    className="input-field pr-7 font-semibold text-xs appearance-none"
                    style={{ color: METHOD_COLORS[config.method] || '#e8eaed', width: '110px' }}>
                    {HTTP_METHODS.map(m => <option key={m} value={m} style={{ color: '#e8eaed' }}>{m}</option>)}
                  </select>
                </div>
                <UrlAutocomplete value={config.url} onChange={v => update('url', v)} required={!isScenario} />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="section-label">Headers</p>
                  <button type="button" onClick={addHeader} className="text-xs font-medium" style={{ color: 'var(--accent-hover)' }}>+ Add</button>
                </div>
                {config.headers.map((h, i) => (
                  <div key={i} className="flex gap-2 mb-2">
                    <input value={h.key} onChange={e => updateHeader(i, 'key', e.target.value)} placeholder="Key" className="input-field flex-1 text-xs font-mono" />
                    <input value={h.value} onChange={e => updateHeader(i, 'value', e.target.value)} placeholder="Value" className="input-field flex-1 text-xs" />
                    <button type="button" onClick={() => removeHeader(i)} className="px-2 text-sm transition-colors" style={{ color: 'var(--text-muted)' }}
                      onMouseOver={e => { (e.currentTarget.style.color as any) = '#f87171'; }}
                      onMouseOut={e => { (e.currentTarget.style.color as any) = 'var(--text-muted)'; }}>&times;</button>
                  </div>
                ))}
              </div>

              {['POST', 'PUT', 'PATCH'].includes(config.method) && (
                <div>
                  <p className="section-label mb-2">Body</p>
                  <textarea value={config.body} onChange={e => update('body', e.target.value)}
                    placeholder='{ "key": "value" }'
                    rows={5} className="input-field font-mono text-xs w-full leading-relaxed" />
                </div>
              )}
            </div>
          )}

          {activeTab === 'endpoint' && isScenario && <ScenarioBuilder steps={config.scenario} onChange={(s: ScenarioStep[]) => update('scenario', s)} />}
          {activeTab === 'auth' && <AuthPanel auth={config.auth} onChange={(a: AuthConfig) => update('auth', a)} />}
          {activeTab === 'assertions' && <AssertionsPanel assertions={config.assertions} onChange={(a: Assertion[]) => update('assertions', a)} />}
          {activeTab === 'sla' && <SLAPanel sla={config.sla} onChange={(s: SLAThresholds) => update('sla', s)} />}
          {activeTab === 'env' && <EnvVarsPanel variables={config.envVariables} onChange={(v: EnvVariable[]) => update('envVariables', v)} />}
        </div>
      </div>

      <div className="card">
        <p className="section-label mb-4">Load Configuration</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <NumField label="Requests" value={config.totalRequests} onChange={v => update('totalRequests', v)} min={1} max={50000} />
          <NumField label="Concurrency" value={config.concurrency} onChange={v => update('concurrency', v)} min={1} max={500} />
          <NumField label="Ramp-up (s)" value={config.rampUpTime} onChange={v => update('rampUpTime', v)} min={0} max={120} />
        </div>

        <button type="button" onClick={() => setShowAdvanced(!showAdvanced)}
          className="mt-4 text-xs font-medium transition-colors"
          style={{ color: 'var(--text-muted)' }}
          onMouseOver={e => { (e.currentTarget.style.color as any) = 'var(--text-secondary)'; }}
          onMouseOut={e => { (e.currentTarget.style.color as any) = 'var(--text-muted)'; }}
        >
          {showAdvanced ? '- Less' : '+ More'} options
        </button>

        {showAdvanced && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4 animate-slide-up">
            <NumField label="Duration (s)" value={config.duration} onChange={v => update('duration', v)} min={0} max={300} />
            <NumField label="Delay (ms)" value={config.requestDelay} onChange={v => update('requestDelay', v)} min={0} max={10000} />
            <NumField label="Timeout (ms)" value={config.timeout} onChange={v => update('timeout', v)} min={1000} max={120000} />
            <NumField label="Warm-up" value={config.warmUpRequests} onChange={v => update('warmUpRequests', v)} min={0} max={1000} />
          </div>
        )}
      </div>

      {confirmHighLoad && (
        <div className="p-4 rounded-lg animate-slide-up" style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)' }}>
          <p className="text-sm font-medium mb-3" style={{ color: '#fca5a5' }}>
            High-load: {config.totalRequests} requests at {config.concurrency} concurrency. Confirm you have permission.
          </p>
          <div className="flex gap-2">
            <button type="submit" className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white" style={{ background: '#dc2626' }}>Confirm &amp; Start</button>
            <button type="button" onClick={() => setConfirmHighLoad(false)} className="btn-secondary text-xs">Cancel</button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary text-sm">
          {isScenario ? 'Run Scenario' : 'Run Test'}
        </button>
        <button type="button" onClick={saveConfig} className="btn-secondary text-xs">Save Config</button>
      </div>
    </form>
  );
}

function ModeButton({ active, onClick, children, accent }: { active: boolean; onClick: () => void; children: React.ReactNode; accent?: boolean }) {
  const activeColor = accent ? 'rgba(139,92,246,0.15)' : 'var(--accent-glow)';
  const activeBorder = accent ? 'rgba(139,92,246,0.3)' : 'var(--border-active)';
  const activeText = accent ? '#c4b5fd' : 'var(--accent-hover)';
  return (
    <button type="button" onClick={onClick}
      className="px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-150"
      style={{
        background: active ? activeColor : 'var(--bg-raised)',
        border: `1px solid ${active ? activeBorder : 'var(--border-subtle)'}`,
        color: active ? activeText : 'var(--text-muted)',
      }}>
      {children}
    </button>
  );
}

function NumField({ label, value, onChange, min, max }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number;
}) {
  return (
    <div>
      <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-muted)' }}>{label}</label>
      <input type="number" value={value} onChange={e => onChange(Number(e.target.value))} min={min} max={max} className="input-field w-full tabular-nums" />
    </div>
  );
}
