import { useEffect, useMemo, useState } from 'react';
import { WDI_KIND_LABEL } from '../lib/wdi';
import { loadSavedWdis, matchesWdi, type SavedWdi } from '../lib/wdiSubmit';
import WdiGrowth from './WdiGrowth';
import WdiRecruitment from './WdiRecruitment';
import AgentHome from './AgentHome';

/** WDIs tab: real estate growth (WDIs and agents vs last year) and the saved WDI reports. */
export default function WdiList({ onRevise, onClose }: { onRevise: (r: SavedWdi) => void; onClose: () => void }) {
  const [tab, setTab] = useState<'growth' | 'recruit' | 'reps' | 'reports'>('growth');
  return (
    <div className="screen">
      <div className="row-between">
        <h2>WDIs</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <div className="chips">
        <button className={tab === 'growth' ? 'primary' : ''} onClick={() => setTab('growth')}>Real estate growth</button>
        <button className={tab === 'recruit' ? 'primary' : ''} onClick={() => setTab('recruit')}>Agent recruitment</button>
        <button className={tab === 'reps' ? 'primary' : ''} onClick={() => setTab('reps')}>Corry &amp; Jared</button>
        <button className={tab === 'reports' ? 'primary' : ''} onClick={() => setTab('reports')}>WDI reports</button>
      </div>
      {tab === 'growth' ? <WdiGrowth /> : tab === 'recruit' ? <WdiRecruitment /> : tab === 'reps' ? <AgentHome office /> : <Reports onRevise={onRevise} />}
    </div>
  );
}

/** Saved WDI inspections, newest first. Office, managers and admins can reopen one to correct it and re-issue. */
function Reports({ onRevise }: { onRevise: (r: SavedWdi) => void }) {
  const [rows, setRows] = useState<SavedWdi[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { loadSavedWdis().then(setRows).catch(e => setErr((e as Error).message)); }, []);
  const shown = useMemo(() => (rows ?? []).filter(r => matchesWdi(r, q)), [rows, q]);

  return (
    <>
      <p className="small muted">Find a saved WDI to fix a mistake or send updated reports after treatment. Re-issuing keeps the report number, inspector, inspection date and signature, marks the PDFs "Revised", adds them to FieldRoutes next to the originals, and puts a new email draft in office@.</p>
      <input placeholder="Search address, customer, agent, inspector or WDI #" value={q} onChange={e => setQ(e.target.value)} />
      {err && <p className="warn small">{navigator.onLine ? err : "You're offline. WDI reports load when you have signal."}</p>}
      {!rows && !err && <p className="muted">Loading…</p>}
      {rows && !shown.length && <p className="muted">{rows.length ? 'No match.' : 'No WDI inspections saved yet.'}</p>}
      {shown.map(r => {
        const c = r.customers;
        return (
          <section key={r.id} className="card">
            <div className="row-between">
              <strong>WDI #{r.number} · {c?.address || 'No address'}{c?.city ? `, ${c.city}` : ''}</strong>
              <button className="primary" disabled={!r.app_draft} onClick={() => onRevise(r)}>Correct and re-issue</button>
            </div>
            <p className="small muted">
              {WDI_KIND_LABEL[r.kind]} · {[c?.first_name, c?.last_name].filter(Boolean).join(' ') || 'No name'} · inspected {r.inspected_on} by {r.inspector_name}
              {r.agent_name ? ` · agent ${r.agent_name}` : ''}
              {r.revision > 0 ? ` · revised ${r.revision} time${r.revision > 1 ? 's' : ''}` : ''}
            </p>
          </section>
        );
      })}
    </>
  );
}
