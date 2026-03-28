import { useState } from 'react';
import type { ScenarioStep, VariableExtractor, Assertion } from '../types.ts';
import AssertionsPanel from './AssertionsPanel.tsx';

interface Props {
  steps: ScenarioStep[];
  onChange: (steps: ScenarioStep[]) => void;
}

const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'] as const;

function makeStep(index: number): ScenarioStep {
  return {
    id: crypto.randomUUID(),
    name: `Step ${index + 1}`,
    url: '',
    method: 'GET',
    headers: {},
    body: null,
    extractors: [],
    assertions: [],
    delayBefore: 0,
  };
}

export default function ScenarioBuilder({ steps, onChange }: Props) {
  const [expandedStep, setExpandedStep] = useState<string | null>(steps[0]?.id || null);

  const addStep = () => {
    const newStep = makeStep(steps.length);
    onChange([...steps, newStep]);
    setExpandedStep(newStep.id);
  };

  const removeStep = (index: number) => {
    const updated = steps.filter((_, i) => i !== index);
    onChange(updated);
    if (expandedStep === steps[index].id) {
      setExpandedStep(updated[0]?.id || null);
    }
  };

  const updateStep = (index: number, patch: Partial<ScenarioStep>) => {
    const updated = [...steps];
    updated[index] = { ...updated[index], ...patch };
    onChange(updated);
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= steps.length) return;
    const updated = [...steps];
    [updated[index], updated[newIndex]] = [updated[newIndex], updated[index]];
    onChange(updated);
  };

  const addExtractor = (stepIndex: number) => {
    const step = steps[stepIndex];
    updateStep(stepIndex, {
      extractors: [...step.extractors, { name: '', source: 'body', path: '' }],
    });
  };

  const updateExtractor = (stepIndex: number, extIndex: number, patch: Partial<VariableExtractor>) => {
    const step = steps[stepIndex];
    const extractors = [...step.extractors];
    extractors[extIndex] = { ...extractors[extIndex], ...patch };
    updateStep(stepIndex, { extractors });
  };

  const removeExtractor = (stepIndex: number, extIndex: number) => {
    const step = steps[stepIndex];
    updateStep(stepIndex, { extractors: step.extractors.filter((_, i) => i !== extIndex) });
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        Define a sequence of API calls. Each iteration runs all steps in order.
        Extract values from responses to use as <code className="bg-gray-800 px-1 rounded">{'{{variables}}'}</code> in later steps.
      </p>

      {steps.map((step, i) => {
        const isExpanded = expandedStep === step.id;
        return (
          <div key={step.id} className="border border-gray-700 rounded-lg overflow-hidden">
            <div
              className="flex items-center gap-2 px-4 py-3 bg-gray-800/50 cursor-pointer hover:bg-gray-800"
              onClick={() => setExpandedStep(isExpanded ? null : step.id)}
            >
              <span className="text-xs font-mono text-gray-500 w-6">{i + 1}.</span>
              <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                step.method === 'GET' ? 'bg-green-900/50 text-green-400' :
                step.method === 'POST' ? 'bg-blue-900/50 text-blue-400' :
                step.method === 'PUT' ? 'bg-yellow-900/50 text-yellow-400' :
                step.method === 'DELETE' ? 'bg-red-900/50 text-red-400' :
                'bg-gray-700 text-gray-300'
              }`}>{step.method}</span>
              <span className="text-sm text-gray-300 truncate flex-1">{step.name || step.url || 'New Step'}</span>
              <div className="flex items-center gap-1 shrink-0">
                <button type="button" onClick={e => { e.stopPropagation(); moveStep(i, -1); }} className="p-1 text-gray-500 hover:text-gray-300 text-xs" title="Move up">&#9650;</button>
                <button type="button" onClick={e => { e.stopPropagation(); moveStep(i, 1); }} className="p-1 text-gray-500 hover:text-gray-300 text-xs" title="Move down">&#9660;</button>
                <button type="button" onClick={e => { e.stopPropagation(); removeStep(i); }} className="p-1 text-red-400 hover:text-red-300 text-sm">&times;</button>
              </div>
            </div>

            {isExpanded && (
              <div className="p-4 space-y-4 bg-gray-900/50">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Step Name</label>
                  <input value={step.name} onChange={e => updateStep(i, { name: e.target.value })} className="input-field w-full text-sm" placeholder="Login Request" />
                </div>

                <div className="grid grid-cols-[120px_1fr] gap-2">
                  <select value={step.method} onChange={e => updateStep(i, { method: e.target.value })} className="input-field text-sm">
                    {METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <input
                    type="text"
                    value={step.url}
                    onChange={e => updateStep(i, { url: e.target.value })}
                    placeholder="https://api.example.com/{{endpoint}}"
                    className="input-field text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs text-gray-500 mb-1">Headers (JSON)</label>
                  <textarea
                    value={typeof step.headers === 'string' ? step.headers : JSON.stringify(step.headers || {}, null, 2)}
                    onChange={e => {
                      try { updateStep(i, { headers: JSON.parse(e.target.value) }); } catch { /* keep typing */ }
                    }}
                    rows={2}
                    className="input-field w-full font-mono text-xs"
                    placeholder='{"Content-Type": "application/json"}'
                  />
                </div>

                {['POST', 'PUT', 'PATCH'].includes(step.method) && (
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Body (JSON)</label>
                    <textarea
                      value={typeof step.body === 'string' ? step.body : JSON.stringify(step.body || '', null, 2)}
                      onChange={e => {
                        try { updateStep(i, { body: JSON.parse(e.target.value) }); } catch { updateStep(i, { body: e.target.value }); }
                      }}
                      rows={3}
                      className="input-field w-full font-mono text-xs"
                      placeholder='{"username": "{{user}}", "password": "{{pass}}"}'
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Delay Before Step (ms)</label>
                  <input type="number" value={step.delayBefore} onChange={e => updateStep(i, { delayBefore: Number(e.target.value) })} className="input-field w-32 text-sm" min={0} />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs text-gray-500">Variable Extractors</label>
                    <button type="button" onClick={() => addExtractor(i)} className="text-xs text-blue-400 hover:text-blue-300">+ Add</button>
                  </div>
                  {step.extractors.map((ext, ei) => (
                    <div key={ei} className="flex items-center gap-2 mb-2">
                      <input value={ext.name} onChange={e => updateExtractor(i, ei, { name: e.target.value })} placeholder="varName" className="input-field text-xs font-mono w-28" />
                      <select value={ext.source} onChange={e => updateExtractor(i, ei, { source: e.target.value as VariableExtractor['source'] })} className="input-field text-xs w-24">
                        <option value="body">Body</option>
                        <option value="header">Header</option>
                        <option value="status">Status</option>
                      </select>
                      <input value={ext.path} onChange={e => updateExtractor(i, ei, { path: e.target.value })} placeholder={ext.source === 'body' ? '$.data.token' : 'Header-Name'} className="input-field text-xs font-mono flex-1" />
                      <button type="button" onClick={() => removeExtractor(i, ei)} className="text-red-400 hover:text-red-300 text-sm">&times;</button>
                    </div>
                  ))}
                </div>
                <div>
                  <label className="text-xs text-gray-500 block mb-2">Step Assertions</label>
                  <AssertionsPanel
                    assertions={step.assertions}
                    onChange={(assertions: Assertion[]) => updateStep(i, { assertions })}
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}

      <button type="button" onClick={addStep} className="w-full py-3 border-2 border-dashed border-gray-700 rounded-lg text-gray-400 hover:text-gray-300 hover:border-gray-600 transition-colors text-sm">
        + Add Step
      </button>
    </div>
  );
}
