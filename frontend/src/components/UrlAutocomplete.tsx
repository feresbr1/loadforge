import { useState, useRef, useEffect } from 'react';

const STORAGE_KEY = 'loadforge_url_history';
const MAX_HISTORY = 30;

function getUrlHistory(): string[] {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
  catch { return []; }
}

export function saveUrlToHistory(url: string) {
  if (!url || url.length < 5) return;
  const history = getUrlHistory().filter(u => u !== url);
  history.unshift(url);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)));
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}

export default function UrlAutocomplete({ value, onChange, required }: Props) {
  const [open, setOpen] = useState(false);
  const [history] = useState(getUrlHistory);
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = value.length > 0
    ? history.filter(u => u.toLowerCase().includes(value.toLowerCase()) && u !== value)
    : history;

  const showDropdown = open && filtered.length > 0;

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const select = (url: string) => {
    onChange(url);
    setOpen(false);
    setHighlightIndex(-1);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showDropdown) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex(prev => Math.min(prev + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && highlightIndex >= 0) {
      e.preventDefault();
      select(filtered[highlightIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  // Highlight matching substring
  const highlightMatch = (url: string) => {
    if (!value) return url;
    const idx = url.toLowerCase().indexOf(value.toLowerCase());
    if (idx === -1) return url;
    return (
      <>
        {url.slice(0, idx)}
        <span style={{ color: 'var(--accent-hover)', fontWeight: 600 }}>{url.slice(idx, idx + value.length)}</span>
        {url.slice(idx + value.length)}
      </>
    );
  };

  const removeUrl = (e: React.MouseEvent, url: string) => {
    e.stopPropagation();
    const updated = getUrlHistory().filter(u => u !== url);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    // Force re-render by filtering from current list
    filtered.splice(filtered.indexOf(url), 1);
    setHighlightIndex(-1);
  };

  return (
    <div ref={wrapperRef} className="relative flex-1">
      <input
        ref={inputRef}
        type="url"
        value={value}
        onChange={e => { onChange(e.target.value); setOpen(true); setHighlightIndex(-1); }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder="https://api.example.com/v1/resource"
        required={required}
        className="input-field w-full font-mono text-sm"
        autoComplete="off"
      />

      {showDropdown && (
        <div
          className="absolute z-50 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-lg py-1"
          style={{
            background: 'var(--bg-raised)',
            border: '1px solid var(--border-default)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
          }}
        >
          {filtered.length > 0 && value.length === 0 && (
            <p className="px-3 py-1 text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Recent URLs
            </p>
          )}
          {filtered.map((url, i) => (
            <div
              key={url}
              className="flex items-center gap-2 px-3 py-1.5 cursor-pointer transition-colors"
              style={{
                background: i === highlightIndex ? 'rgba(99,102,241,0.1)' : 'transparent',
                color: 'var(--text-secondary)',
              }}
              onMouseEnter={() => setHighlightIndex(i)}
              onClick={() => select(url)}
            >
              <span className="flex-1 text-xs font-mono truncate">{highlightMatch(url)}</span>
              <button
                type="button"
                onClick={e => removeUrl(e, url)}
                className="shrink-0 text-xs px-1 opacity-0 hover:opacity-100 transition-opacity"
                style={{ color: 'var(--text-muted)' }}
                onMouseOver={e => { (e.currentTarget.style.color as any) = '#f87171'; (e.currentTarget.style.opacity as any) = '1'; }}
                onMouseOut={e => { (e.currentTarget.style.color as any) = 'var(--text-muted)'; }}
              >
                &times;
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
