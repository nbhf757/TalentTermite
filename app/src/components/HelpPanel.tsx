import { useEffect, useMemo, useState } from 'react';
import { helpFor, updatesFor } from '../lib/help';

/** ? Help: the guide for what this login can use, with a search box and the update history. */
export default function HelpPanel({ role, email, start, onClose, onSignOut }: {
  role: string; email: string; start?: string; onClose: () => void; onSignOut: () => void;
}) {
  const [q, setQ] = useState(start ?? '');
  const [tab, setTab] = useState<'help' | 'updates'>('help');
  const sections = useMemo(() => helpFor(role, q), [role, q]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="Help">
        <div className="row-between">
          <h2>{tab === 'help' ? 'Help' : 'Update history'}</h2>
          <button onClick={onClose}>Close</button>
        </div>
        {tab === 'help' ? <>
          <input placeholder="Search Help" value={q} onChange={e => setQ(e.target.value)} />
          {sections.length === 0 && <p className="muted small">No Help topic matches. Try another word, or send it with Feedback.</p>}
          {sections.map(s => (
            <section key={s.title} className="help-sec">
              <h3>{s.title}</h3>
              {s.topics.map(t => (
                <details key={t.title} open={!!q}>
                  <summary>{t.title}</summary>
                  <p>{t.text}</p>
                </details>
              ))}
            </section>
          ))}
        </> : updatesFor(role).map(u => (
          <section key={u.id} className="help-sec"><h3>{u.date}: {u.title}</h3><p>{u.text}</p></section>
        ))}
        <div className="help-foot">
          <button className="link" onClick={() => setTab(tab === 'help' ? 'updates' : 'help')}>{tab === 'help' ? 'Update history' : 'Back to Help'}</button>
          <span className="small muted">Signed in as {email}</span>
          <button onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
