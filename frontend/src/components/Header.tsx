interface HeaderProps {
  view: string;
  onNavigate: (view: any) => void;
  views: Record<string, string>;
}

export default function Header({ view, onNavigate, views }: HeaderProps) {
  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl" style={{ background: 'rgba(7,7,14,0.82)', borderBottom: '1px solid var(--border-subtle)' }}>
      <div className="max-w-7xl mx-auto px-5 sm:px-8">
        <div className="flex items-center justify-between h-14">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--accent-glow)', border: '1px solid rgba(99,102,241,0.25)' }}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8.5 1L3 9.5h4.5L6.5 15 13 6.5H8.5L9.5 1z" fill="#818cf8" stroke="#818cf8" strokeWidth="0.5"/></svg>
            </div>
            <span className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Load<span style={{ color: 'var(--accent-hover)' }}>forge</span>
            </span>
          </div>

          <nav className="flex items-center gap-0.5 p-0.5 rounded-lg" style={{ background: 'var(--bg-raised)' }}>
            <NavPill active={view === views.CONFIG || view === views.RUNNING || view === views.REPORT} onClick={() => onNavigate(views.CONFIG)}>
              Tests
            </NavPill>
            <NavPill active={view === views.HISTORY} onClick={() => onNavigate(views.HISTORY)}>
              History
            </NavPill>
          </nav>
        </div>
      </div>
    </header>
  );
}

function NavPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="px-3 py-1 rounded-md text-xs font-medium transition-all duration-150"
      style={{
        background: active ? 'rgba(99,102,241,0.15)' : 'transparent',
        color: active ? 'var(--accent-hover)' : 'var(--text-muted)',
      }}
    >
      {children}
    </button>
  );
}
