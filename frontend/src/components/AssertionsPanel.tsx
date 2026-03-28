import type { Assertion, AssertionTarget, AssertionOperator } from '../types.ts';

interface Props {
  assertions: Assertion[];
  onChange: (assertions: Assertion[]) => void;
}

const TARGETS: { value: AssertionTarget; label: string; operators: AssertionOperator[] }[] = [
  { value: 'status', label: 'Status Code', operators: ['eq', 'neq', 'lt', 'lte', 'gt', 'gte'] },
  { value: 'responseTime', label: 'Response Time (ms)', operators: ['lt', 'lte', 'gt', 'gte'] },
  { value: 'bodyContains', label: 'Body Contains', operators: ['contains'] },
  { value: 'bodyJson', label: 'JSON Path', operators: ['eq', 'neq', 'contains', 'exists'] },
  { value: 'headerExists', label: 'Header Exists', operators: ['exists'] },
  { value: 'headerEquals', label: 'Header Equals', operators: ['eq'] },
];

const OP_LABELS: Record<AssertionOperator, string> = {
  eq: '=', neq: '!=', lt: '<', lte: '<=', gt: '>', gte: '>=', contains: 'contains', exists: 'exists',
};

export default function AssertionsPanel({ assertions, onChange }: Props) {
  const add = () => {
    onChange([...assertions, {
      id: crypto.randomUUID(),
      target: 'status',
      operator: 'eq',
      value: 200,
    }]);
  };

  const update = (index: number, patch: Partial<Assertion>) => {
    const updated = [...assertions];
    updated[index] = { ...updated[index], ...patch };
    if (patch.target) {
      const targetConfig = TARGETS.find(t => t.value === patch.target);
      if (targetConfig && !targetConfig.operators.includes(updated[index].operator)) {
        updated[index].operator = targetConfig.operators[0];
      }
    }
    onChange(updated);
  };

  const remove = (index: number) => onChange(assertions.filter((_, i) => i !== index));

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        Assertions are checked on every request. Failed assertions count as test failures.
      </p>

      {assertions.map((a, i) => {
        const targetConfig = TARGETS.find(t => t.value === a.target);
        const showPath = a.target === 'bodyJson';
        const showHeader = a.target === 'headerExists' || a.target === 'headerEquals';
        const showValue = a.operator !== 'exists';

        return (
          <div key={a.id} className="flex flex-wrap items-center gap-2 bg-gray-800/50 rounded-lg p-3 border border-gray-700/50">
            <select
              value={a.target}
              onChange={e => update(i, { target: e.target.value as AssertionTarget })}
              className="input-field text-sm"
            >
              {TARGETS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>

            {showPath && (
              <input
                value={a.path || ''}
                onChange={e => update(i, { path: e.target.value })}
                placeholder="$.data.id"
                className="input-field text-sm font-mono w-32"
              />
            )}

            {showHeader && (
              <input
                value={a.headerName || ''}
                onChange={e => update(i, { headerName: e.target.value })}
                placeholder="Header-Name"
                className="input-field text-sm w-36"
              />
            )}

            <select
              value={a.operator}
              onChange={e => update(i, { operator: e.target.value as AssertionOperator })}
              className="input-field text-sm w-24"
            >
              {targetConfig?.operators.map(op => (
                <option key={op} value={op}>{OP_LABELS[op]}</option>
              ))}
            </select>

            {showValue && (
              <input
                value={a.value}
                onChange={e => update(i, { value: e.target.value })}
                placeholder="Expected value"
                className="input-field text-sm flex-1 min-w-[120px]"
              />
            )}

            <button type="button" onClick={() => remove(i)} className="px-2 text-red-400 hover:text-red-300 text-lg shrink-0">&times;</button>
          </div>
        );
      })}

      <button type="button" onClick={add} className="text-sm text-blue-400 hover:text-blue-300">
        + Add Assertion
      </button>
    </div>
  );
}
