import { useCallback, useEffect, useState } from 'react';
import { alreadyClaimed, byWeek, claimAgent, decideClaim, firstName, loadAgentView, shortDate, weekLabel, type AgentView, type OtherAgent } from '../lib/agents';
import BigJobs from './BigJobs';

/** Agent list page (Nathan 2026-12-16). An 'agent' login (Corry, Jared) sees only this: their weekly new real estate agents,
 *  plus a place to claim or add agents they're working that aren't counted for them. The office opens it from WDIs,
 *  picks a rep, and approves or declines claims. */
export default function AgentHome({ office = false }: { office?: boolean }) {
  const [rep, setRep] = useState<string | undefined>(undefined);
  const [d, setD] = useState<AgentView | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { setErr(''); loadAgentView(rep).then(setD).catch(e => setErr((e as Error).message)); }, [rep]);
  useEffect(() => { load(); }, [load]);
  if (err) return <p className="warn small">{navigator.onLine ? err : "You're offline. Your list loads when you have signal."}</p>;
  if (!d) return <p className="muted">Loading your agents…</p>;
  const [w0, w1] = d.weeks;
  const last4 = d.weeks.slice(0, 4).reduce((s, w) => s + w.mine, 0);
  const max = Math.max(1, ...d.weeks.map(w => w.mine));
  const groups = byWeek(d.agents, d.weeks);
  const me = firstName(d.rep);
  return (
    <div className="screen agent-home">
      {office && d.is_office && (
        <div className="chips">
          {d.reps.map(r => <button key={r} className={d.rep === r ? 'primary' : ''} onClick={() => setRep(r)}>{firstName(r)}</button>)}
        </div>
      )}
      {office && d.pending && d.pending.length > 0 && <Pending d={d} onDone={load} />}
      <div className="agent-hero">
        <div>
          <div className="agent-hero-name">{office ? `${d.rep}'s agents` : `${me}'s agents`}</div>
          <div className="small">New real estate agents: first WDI with us in over a year</div>
        </div>
        <div className="agent-hero-num"><span>{w0?.mine ?? 0}</span><small>this week</small></div>
      </div>
      <div className="kpis">
        <div className="kpi"><div className="kpi-label">Last week</div><div className="kpi-value">{w1?.mine ?? 0}</div><div className="kpi-sub">of {w1?.all ?? 0} new agents company-wide</div></div>
        <div className="kpi"><div className="kpi-label">Last 4 weeks</div><div className="kpi-value">{last4}</div><div className="kpi-sub">new agents credited to {office ? firstName(d.rep) : 'you'}</div></div>
        <div className="kpi"><div className="kpi-label">On {office ? 'the' : 'your'} list</div><div className="kpi-value">{d.agents.length}</div>
          <div className="kpi-sub">{d.agents.filter(a => a.wdis > 1).length} sent another WDI since</div></div>
      </div>
      {!office && <BigJobs />}
      <section className="card">
        <h3>Week by week</h3>
        <div className="agent-weeks">
          {[...d.weeks].reverse().map(w => (
            <div key={w.week} className={`agent-week${w.week === d.week_start ? ' now' : ''}`} title={`${weekLabel(w.week, d.week_start)}: ${w.mine} of ${w.all}`}>
              <span className="agent-week-n">{w.mine || ''}</span>
              <span className="agent-week-bar" style={{ height: `${Math.round((w.mine / max) * 100)}%` }} />
              <span className="agent-week-d">{shortDate(w.week).replace(/ .*/, '')}<br />{shortDate(w.week).replace(/^\S+ /, '')}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <h3>{office ? 'Agents' : 'Your agents'}</h3>
        {groups.length === 0 && <p className="small muted">No agents on {office ? 'this' : 'your'} list yet. Claim the ones you're working below.</p>}
        {groups.map(g => (
          <div key={g.week} className="agent-group">
            <div className="agent-group-h">{g.week === 'older' ? 'Earlier' : weekLabel(g.week, d.week_start)} <span className="muted">({g.agents.length})</span></div>
            {g.agents.map(a => (
              <div key={`${a.flag_id}-${a.agent}`} className="agent-row">
                <div className="agent-row-main">
                  <strong>{a.agent}</strong>{a.how === 'claimed' && <span className="agent-tag">claimed</span>}
                  <div className="small muted">{a.brokerage || 'Brokerage not listed'}</div>
                </div>
                <div className="agent-row-side small">
                  <div>First WDI {shortDate(a.first_day)}</div>
                  <div className={a.wdis > 1 ? 'good' : 'muted'}>{a.wdis} WDI{a.wdis === 1 ? '' : 's'}{a.last_wdi && a.wdis > 1 ? `, last ${shortDate(a.last_wdi)}` : ''}</div>
                </div>
              </div>
            ))}
          </div>
        ))}
      </section>
      <ClaimSection d={d} office={office} onDone={load} />
      <p className="small muted">From FieldRoutes (read only), refreshed nightly. An agent counts as new when their customer's WDI is the first
        one with us in over a year. {d.rep === 'Corry Scott' ? 'Corry\'s are the "TMR- Corry Special" WDIs. ' : ''}Claimed agents count once the office approves.</p>
    </div>
  );
}

function ClaimSection({ d, office, onDone }: { d: AgentView; office: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ agent_name: '', brokerage: '', contact: '', note: '' });
  const repArg = office ? d.rep : undefined;
  const claim = async (o: OtherAgent) => {
    const note = o.credited_to ? window.prompt(`${o.agent} is credited to ${firstName(o.credited_to)}. Why should they count for ${office ? firstName(d.rep) : 'you'}? (The office decides.)`) : '';
    if (note === null) return;
    setBusy(o.flag_id); setMsg('');
    try { await claimAgent({ agent_name: o.agent, flag_id: o.flag_id, brokerage: o.brokerage ?? undefined, note: note || undefined, rep: repArg }); setMsg(`Sent: ${o.agent}. The office will approve it.`); onDone(); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };
  const add = async () => {
    if (!form.agent_name.trim()) { setMsg("Add the agent's name."); return; }
    setBusy('add'); setMsg('');
    try { await claimAgent({ ...form, rep: repArg }); setForm({ agent_name: '', brokerage: '', contact: '', note: '' }); setMsg('Sent. The office will add it to the list.'); onDone(); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };
  return (
    <section className="card">
      <h3>Working an agent who isn't on {office ? 'the' : 'your'} list?</h3>
      <p className="small">Tap <strong>Mine</strong> on a new agent below, or add one by hand. The office (John or Lindsey) approves it, then it counts.</p>
      {d.others.length > 0 && (
        <div className="agent-others">
          <div className="agent-group-h">New agents, last 4 weeks</div>
          {d.others.map(o => {
            const done = alreadyClaimed(d.claims, o.flag_id);
            return (
              <div key={o.flag_id} className="agent-row">
                <div className="agent-row-main"><strong>{o.agent}</strong>
                  <div className="small muted">{o.brokerage || 'Brokerage not listed'} · first WDI {shortDate(o.first_day)}{o.credited_to ? ` · credited to ${firstName(o.credited_to)}` : ''}</div></div>
                <button disabled={done || busy === o.flag_id} onClick={() => claim(o)}>{done ? 'Sent ✓' : o.credited_to ? 'Dispute' : 'Mine'}</button>
              </div>
            );
          })}
        </div>
      )}
      <div className="agent-add">
        <div className="agent-group-h">Add an agent</div>
        <label>Agent name<input value={form.agent_name} onChange={e => setForm({ ...form, agent_name: e.target.value })} placeholder="First and last name" /></label>
        <label>Brokerage<input value={form.brokerage} onChange={e => setForm({ ...form, brokerage: e.target.value })} /></label>
        <label>Phone or email<input value={form.contact} onChange={e => setForm({ ...form, contact: e.target.value })} /></label>
        <label>Note<input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="e.g. met at the office meeting, first WDI coming" /></label>
        <button className="primary" disabled={busy === 'add'} onClick={add}>{busy === 'add' ? 'Sending…' : 'Send to the office'}</button>
      </div>
      {msg && <p className="small">{msg}</p>}
      {d.claims.length > 0 && (
        <div className="agent-claims">
          <div className="agent-group-h">{office ? 'Requests' : 'Your requests'}</div>
          {d.claims.map(c => (
            <div key={c.id} className="agent-row">
              <div className="agent-row-main"><strong>{c.agent_name}</strong>
                <div className="small muted">{shortDate(c.created_at)}{c.credited_to ? ` · was ${firstName(c.credited_to)}'s` : ''}{c.decision_note ? ` · ${c.decision_note}` : ''}</div></div>
              <span className={`agent-status ${c.status}`}>{c.status === 'pending' ? 'Waiting' : c.status === 'approved' ? 'Approved' : 'Declined'}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Pending({ d, onDone }: { d: AgentView; onDone: () => void }) {
  const [busy, setBusy] = useState('');
  const decide = async (id: string, ok: boolean) => {
    const note = ok ? '' : window.prompt('Reason (the rep sees it)?') ?? null;
    if (note === null) return;
    setBusy(id);
    try { await decideClaim(id, ok, note || undefined); onDone(); } catch (e) { window.alert((e as Error).message); } finally { setBusy(''); }
  };
  return (
    <section className="card agent-pending">
      <h3>Agent claims waiting ({d.pending!.length})</h3>
      {d.pending!.map(p => (
        <div key={p.id} className="agent-row">
          <div className="agent-row-main"><strong>{firstName(p.rep)}: {p.agent_name}</strong>
            <div className="small muted">{[p.brokerage, p.contact, p.credited_to ? `credited to ${firstName(p.credited_to)} now` : null, p.note].filter(Boolean).join(' · ')}</div></div>
          <span className="agent-actions">
            <button className="primary" disabled={busy === p.id} onClick={() => decide(p.id, true)}>Approve</button>
            <button disabled={busy === p.id} onClick={() => decide(p.id, false)}>Decline</button>
          </span>
        </div>
      ))}
    </section>
  );
}
