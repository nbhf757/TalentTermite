import { useEffect, useMemo, useState } from 'react';
import { helpFor, updatesFor } from '../lib/help';
import { findVideos } from '../lib/helpVideos';
import HelpVideos, { useHelpVideos } from './HelpVideos';

/** ? Help: the guide for what this login can use, how-to videos, a search box and the update history. */
export default function HelpPanel({ role, calls, email, start, onClose, onSignOut }: {
  role: string; calls?: boolean; email: string; start?: string; onClose: () => void; onSignOut: () => void;
}) {
  const [q, setQ] = useState(start ?? '');
  const [tab, setTab] = useState<'help' | 'videos' | 'updates'>('help');
  const vids = useHelpVideos();
  const matches = q.trim() ? findVideos(vids.videos ?? [], q).length : 0;
  const sections = useMemo(() => helpFor(role, q, calls), [role, q, calls]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="Help">
        <div className="row-between">
          <h2>{tab === 'updates' ? 'Update history' : 'Help'}</h2>
          <button onClick={onClose}>Close</button>
        </div>
        {tab !== 'updates' && <>
          <div className="chips help-tabs">
            <button className={`chip big${tab === 'help' ? ' on' : ''}`} aria-pressed={tab === 'help'} onClick={() => setTab('help')}>Guide</button>
            <button className={`chip big${tab === 'videos' ? ' on' : ''}`} aria-pressed={tab === 'videos'} onClick={() => setTab('videos')}>▶ Videos</button>
          </div>
          <input placeholder={tab === 'videos' ? 'Search videos' : 'Search Help'} value={q} onChange={e => setQ(e.target.value)} />
        </>}
        {tab === 'videos' ? <HelpVideos admin={role === 'admin'} q={q} {...vids} /> : tab === 'help' ? <>
          {matches > 0 && <button className="link" onClick={() => setTab('videos')}>▶ {matches === 1 ? '1 video matches' : `${matches} videos match`}</button>}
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
          <button className="link" onClick={() => setTab(tab === 'updates' ? 'help' : 'updates')}>{tab === 'updates' ? 'Back to Help' : 'Update history'}</button>
          <span className="small muted">Signed in as {email}</span>
          <button onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
