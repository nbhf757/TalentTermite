import { useEffect, useMemo, useState } from 'react';
import { jobFlags, loadCostSettings, loadJobs, MISSING_TEXT, saveTicket, type CostSettings, type JobRow } from '../lib/jobs';
import { money as $ } from '../lib/proposalDoc';

/** Sold and open jobs. Office enters the FieldRoutes ticket; admins also see estimated cost and margin. */
export default function JobsScreen({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<JobRow[] | null>(null);
  const [settings, setSettings] = useState<CostSettings | null>(null);
  const [err, setErr] = useState('');
  const [show, setShow] = useState<'sold' | 'open' | 'flagged'>('sold');
  const [tickets, setTickets] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});

  const load = () => {
    setErr('');
    Promise.all([loadJobs(), loadCostSettings()]).then(([r, s]) => { setRows(r); setSettings(s); }).catch(e => setErr((e as Error).message));
  };
  useEffect(load, []);

  const flagPct = settings?.margin_flag_pct ?? 45;
  const canSeeCosts = !!settings; // cost_settings is admin-only, so this is the admin check
  const shown = useMemo(() => (rows ?? []).filter(r =>
    show === 'sold' ? r.status === 'signed' : show === 'open' ? r.status !== 'signed' : jobFlags(r, flagPct).length > 0), [rows, show, flagPct]);

  const sold = (rows ?? []).filter(r => r.status === 'signed');
  const costed = sold.filter(r => r.costing && r.costing.revenue > 0);
  const rev = costed.reduce((s, r) => s + r.costing!.revenue, 0), margin = costed.reduce((s, r) => s + r.costing!.margin, 0);

  const commit = async (r: JobRow) => {
    const v = tickets[r.id];
    if (v === undefined || v.trim() === (r.fr_ticket_id ?? '')) return;
    try { await saveTicket(r.id, v); setSaved(s => ({ ...s, [r.id]: 'Saved' })); setRows(rs => rs!.map(x => x.id === r.id ? { ...x, fr_ticket_id: v.trim() || null } : x)); }
    catch (e) { setSaved(s => ({ ...s, [r.id]: (e as Error).message })); }
  };

  return (
    <div className="screen">
      <div className="row-between">
        <h2>Jobs</h2>
        <button onClick={onClose}>Back</button>
      </div>
      {err && <p className="warn small">{navigator.onLine ? err : "You're offline. Jobs load when you have signal."}</p>}
      {!rows && !err && <p className="muted">Loading…</p>}
      {canSeeCosts && rows && (
        <p className="small">
          Last 6 months: {sold.length} sold, {$(rev)} revenue, estimated margin {rev > 0 ? `${Math.round((100 * margin) / rev)}%` : 'n/a'}.{' '}
          <span className="muted">Estimates use DRAFT hours and the costs in Prices &gt; Materials. Only admins see costs.</span>
        </p>
      )}
      <div className="chips">
        {(['sold', 'open', ...(canSeeCosts ? ['flagged'] as const : [])] as const).map(k => (
          <button key={k} className={show === k ? 'chip on' : 'chip'} onClick={() => setShow(k)}>
            {k === 'sold' ? 'Sold' : k === 'open' ? 'Open' : `Needs a look (${(rows ?? []).filter(r => jobFlags(r, flagPct).length).length})`}
          </button>
        ))}
      </div>
      {rows && shown.length === 0 && <p className="muted">Nothing here.</p>}
      {shown.map(r => {
        const c = r.costing, flags = canSeeCosts ? jobFlags(r, flagPct) : [];
        return (
          <section key={r.id} className={`card open-row${flags.length ? ' stale' : ''}`}>
            <div className="row-between">
              <strong>#{r.number} {r.customer}</strong>
              <span>{$(r.total)}</span>
            </div>
            <div className="small muted">{r.address}{r.rep && <> · {r.rep}</>}{r.discount_pct > 0 && <> · {r.discount_pct}% off</>}</div>
            {canSeeCosts && c && (
              <details className="small">
                <summary>
                  Est. margin <strong className={c.margin_pct != null && c.margin_pct < flagPct ? 'warn-text' : ''}>{c.margin_pct == null ? 'n/a' : `${c.margin_pct.toFixed(0)}%`}</strong>
                  {' '}({$(c.margin)}){!c.complete && <span className="draft-tag">INCOMPLETE</span>}
                  {flags.length > 0 && <> · <span className="warn-text">{flags.join(', ')}</span></>}
                </summary>
                <div>Materials {$(c.material_cost)} (with tax) · Labor {c.person_hours} person-hours = {$(c.labor_cost)}{c.other_cost > 0 && <> · Outside {$(c.other_cost)}</>}</div>
                {c.missing.length > 0 && (
                  <div className="muted">Not counted yet: {c.missing.map(m => `${m.name}: ${m.note ? `${m.note} cost` : MISSING_TEXT[m.kind]}`).join("; ")}</div>
                )}
              </details>
            )}
            {r.status === 'signed' && (
              <label className="small ticket-row">FieldRoutes ticket #
                <input inputMode="numeric" value={tickets[r.id] ?? r.fr_ticket_id ?? ''} placeholder="add when booked"
                  onChange={e => { setTickets(t => ({ ...t, [r.id]: e.target.value })); setSaved(s => ({ ...s, [r.id]: '' })); }}
                  onBlur={() => commit(r)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                {saved[r.id] && <span className={saved[r.id] === 'Saved' ? 'muted' : 'warn-text'}>{saved[r.id]}</span>}
              </label>
            )}
          </section>
        );
      })}
    </div>
  );
}
