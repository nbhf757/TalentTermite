import { useCallback, useEffect, useState } from 'react';
import { findingLabel, fmtStart, loadToday, promptStops, statusLabel, type Board, type Stop, type Today } from '../lib/pest';
import PestBoard from './PestBoard';
import PestLeadSheet from './PestLeadSheet';

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const short = (s: Stop) => (s.customer ?? '').replace(/^\d{5} /, '');

/**
 * A pest tech's one page (Nathan 2026-12-15). FieldRoutes is still where they run the route and record the service.
 * Here: a big "I saw something" button, today's homes with a crawl/attic look prompt, and where they stand.
 * The pest lead (Mike Lemley) and the office can switch to any tech's route; their scoreboard shows everyone.
 */
export default function PestHome({ canPick = false, startTech, preview, previewBoard }: { canPick?: boolean; startTech?: string; preview?: Today; previewBoard?: Board }) {
  const [data, setData] = useState<Today | null>(preview ?? null);
  const [pick, setPick] = useState<string | undefined>(startTech);
  const [err, setErr] = useState('');
  const [sheet, setSheet] = useState<{ stop?: Stop } | null>(null);
  const [flash, setFlash] = useState('');
  const load = useCallback(() => {
    if (preview) return;
    loadToday(pick).then(setData).catch(e => setErr((e as Error).message));
  }, [pick, preview]);
  useEffect(() => { load(); }, [load]);

  if (sheet) return <PestLeadSheet stop={sheet.stop} onClose={() => setSheet(null)}
    onSent={m => { setSheet(null); setFlash(m); load(); window.scrollTo(0, 0); }} />;
  if (err && !data) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!data) return <div className="screen"><p className="muted">Loading your route…</p></div>;

  const homes = promptStops(data.stops);
  const left = data.stops.filter(s => s.status !== 1).length;
  return (
    <div className="screen pest-home">
      {flash && <p className="ok pest-flash" onClick={() => setFlash('')}>✓ {flash}</p>}
      <div className="row-between">
        <div>
          <h2 style={{ margin: '4px 0 0' }}>{data.tech}</h2>
          <div className="small muted">{fmtDay(data.day)} · {data.stops.length} stops{left ? `, ${left} to go` : ''}</div>
        </div>
        {canPick && data.techs.length > 1 && (
          <select value={pick ?? data.tech} onChange={e => setPick(e.target.value)} aria-label="Whose route" className="pest-pick">
            {data.techs.map(t => <option key={t}>{t}</option>)}
          </select>
        )}
      </div>

      <button className="primary pest-big" onClick={() => setSheet({})}>👀 I saw something</button>
      <p className="small muted center" style={{ marginTop: 4 }}>Pop the crawl door or attic hatch and look. Wet, moldy, rotten, sagging? Tap it, snap it, send it.</p>

      <section className="card">
        <div className="row-between" style={{ marginTop: 8 }}><strong>Today's homes to peek at</strong><span className="small muted">{homes.length}</span></div>
        {homes.length === 0 && <p className="small muted">Nothing left to check today.</p>}
        {homes.map(s => (
          <button key={s.id} className="pest-stop" onClick={() => setSheet({ stop: s })}>
            <span className={`pest-dot${s.status === 1 ? ' done' : ''}`}>{s.status === 1 ? '✓' : fmtStart(s.start)}</span>
            <span className="pest-stop-main"><strong>{short(s)}</strong><span className="small muted">{s.address} · {s.type}</span></span>
            <span className="pest-stop-go">Saw something ›</span>
          </button>
        ))}
        {data.stops.some(s => s.leads) && <p className="small ok" style={{ marginBottom: 0 }}>Lead sent from {data.stops.filter(s => s.leads).length} stop{data.stops.filter(s => s.leads).length > 1 ? 's' : ''} today.</p>}
      </section>

      <PestBoard today={data.day} preview={previewBoard} />

      {data.recent.length > 0 && (
        <section className="card">
          <div style={{ marginTop: 8 }}><strong>Your recent leads</strong></div>
          {data.recent.map(l => (
            <div key={l.id} className="line small">
              <span className="line-name">{l.customer ?? 'Customer'}<span className="muted"> · {l.findings.map(findingLabel).join(', ')}</span></span>
              <span className={`pest-status ${l.status}`}>{statusLabel(l.status)}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
