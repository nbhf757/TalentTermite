import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDays, behind, bySource, dayET, leadAct, loadNewLeads, place, span, touchText,
  type LeadAction, type NewLeadsData, type Placed,
} from '../lib/newLeads';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const phoneText = (p: string) => { const d = p.replace(/\D/g, '').slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p; };
const ago = (iso: string, now: number) => span((now - Date.parse(iso)) / 60_000);
const MINE = 'talent_new_leads_owner';

type Tab = 'work' | 'later' | 'done' | 'numbers';

/** New leads (Nathan 2026-12-26): homeowner leads with no visit booked, for the office. Follow-ups fill in on their own from Podium,
 *  office@ and FieldRoutes; admins and managers also get speed and booking rate by source. */
export default function NewLeads({ canSeeNumbers, preview, now: fixedNow }: { canSeeNumbers: boolean; preview?: NewLeadsData; now?: number }) {
  const [data, setData] = useState<NewLeadsData | null>(preview ?? null);
  const [now, setNow] = useState(() => fixedNow ?? Date.now());
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('work');
  const [owner, setOwnerRaw] = useState(() => localStorage.getItem(MINE) ?? '');
  const setOwner = (o: string) => { setOwnerRaw(o); localStorage.setItem(MINE, o); };
  const load = useCallback(async () => {
    if (preview) return;
    try { setData(await loadNewLeads()); setNow(Date.now()); setErr(''); } catch (e) { setErr((e as Error).message); }
  }, [preview]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 120_000);
    return () => clearInterval(t);
  }, [load]);
  const placed = useMemo(() => place(data?.leads ?? [], now), [data, now]);
  if (!data) return <p className={err ? 'warn-text' : 'muted'}>{err || 'Loading new leads…'}</p>;

  const act = async (id: string, action: LeadAction, value?: string | null) => { await leadAct(id, action, value); await load(); };
  const mine = (p: Placed) => !owner || (owner === '-' ? !p.s.owner : p.s.owner === owner);
  const replied = placed.replied.filter(mine), fresh = placed.new.filter(mine), due = placed.due.filter(mine), later = placed.later.filter(mine), done = placed.done.filter(mine);
  const today = (p: Placed) => now - Date.parse(p.lead.added_at) < 24 * 3_600_000; // a brand-new lead goes ahead of the old ones
  const late = behind(data.sync, now);
  const people = [...new Set([...data.owners, ...Object.values(placed).flat().map(p => p.s.owner).filter((o): o is string => !!o)])];
  const card = (p: Placed) => <LeadCard key={p.lead.customer_id} p={p} now={now} owners={people} act={act} />;
  return (
    <>
      {err && <p className="warn-text small">{err}</p>}
      <div className="pest-tiles nl-tiles">
        <div className={`pest-tile ${replied.length ? 'nl-hot' : ''}`}><div className="small muted">Waiting on us</div><div className="pest-val">{replied.length}</div></div>
        <div className="pest-tile"><div className="small muted">No contact found</div><div className="pest-val">{fresh.length}</div></div>
        <div className="pest-tile"><div className="small muted">Follow up now</div><div className="pest-val">{due.length}</div></div>
      </div>
      <div className="row-between nl-bar">
        <div className="chips">
          <button className={tab === 'work' ? 'primary' : ''} onClick={() => setTab('work')}>To do ({replied.length + fresh.length + due.length})</button>
          <button className={tab === 'later' ? 'primary' : ''} onClick={() => setTab('later')}>Later ({later.length})</button>
          <button className={tab === 'done' ? 'primary' : ''} onClick={() => setTab('done')}>Finished</button>
          {canSeeNumbers && <button className={tab === 'numbers' ? 'primary' : ''} onClick={() => setTab('numbers')}>Speed by source</button>}
        </div>
        {tab !== 'numbers' && (
          <select aria-label="Whose leads" value={owner} onChange={e => setOwner(e.target.value)}>
            <option value="">Everyone's leads</option><option value="-">No owner yet</option>
            {people.map(o => <option key={o}>{o}</option>)}
          </select>
        )}
      </div>
      {late.length > 0 && <p className="warn-text small">Not up to date: {late.join(', ')}. A recent follow-up may be missing here.</p>}
      {tab === 'work' && <>
        <p className="small muted">Calls and texts in Podium, email from office@ and FieldRoutes notes fill in on their own, about every 10 minutes. Tap a button only when you used your own phone. A lead leaves the list once FieldRoutes has a visit.</p>
        <Group title="They are waiting on us" list={replied} render={card} />
        <Group title="Came in today" list={fresh.filter(today)} render={card} />
        <Group title="No contact found" list={fresh.filter(p => !today(p))} render={card} />
        <Group title="Time to follow up" list={due} render={card} />
        {replied.length + fresh.length + due.length === 0 && <p className="muted">All caught up.</p>}
      </>}
      {tab === 'later' && (later.length ? later.map(card) : <p className="muted">Nothing set for later.</p>)}
      {tab === 'done' && <>
        <p className="small muted">Last 45 days. Put a lead back if it was closed by mistake.</p>
        {done.length ? done.map(card) : <p className="muted">Nothing finished yet.</p>}
      </>}
      {tab === 'numbers' && canSeeNumbers && <Numbers data={data} />}
    </>
  );
}

function Group({ title, list, render }: { title: string; list: Placed[]; render: (p: Placed) => JSX.Element }) {
  return list.length ? <><h3 className="nl-group">{title} <span className="muted">({list.length})</span></h3>{list.map(render)}</> : null;
}

function LeadCard({ p: { lead: l, s }, now, owners, act }: { p: Placed; now: number; owners: string[]; act: (id: string, a: LeadAction, v?: string | null) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(false);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (a: LeadAction, v?: string | null) => {
    setBusy(true); setErr('');
    try { await act(l.customer_id, a, v); setAsk(false); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const today = dayET(now), done = s.bucket === 'done';
  const at9 = (day: string) => `${day}T14:00:00Z`;
  const badge = s.bucket === 'replied' ? `Waiting ${ago(s.since, now)}` : s.bucket === 'new' ? `Waiting ${ago(s.since, now)}`
    : s.bucket === 'due' ? 'Follow up' : s.bucket === 'later' ? `Next ${dayText(s.nextOn!)}` : l.booked ? 'Booked' : 'Closed';
  return (
    <section className={`card nl-card nl-${s.bucket}`}>
      <div className="row-between">
        <div><strong>{l.name || 'No name'}</strong>{l.city && <span className="muted"> · {l.city}</span>}</div>
        <span className={`nl-badge nl-b-${s.bucket}`}>{badge}</span>
      </div>
      <div className="small">{s.why}{s.last && !done ? ` · last: ${touchText(s.last)}, ${when(s.last.at)}` : ''}</div>
      <div className="small muted">{l.channel} · came in {when(l.added_at)}{l.added_by ? ` (typed in by ${l.added_by})` : ''}{l.visit_day ? ` · visit ${dayText(l.visit_day)}` : ''}</div>
      {l.note && l.state !== 'not_fit' && <div className="small nl-note">{l.note}</div>}
      {s.stopTexts && <div className="small warn-text">They texted STOP. Do not text them.</div>}
      {!done && <>
        <div className="nl-act">
          {l.phone && <a className="button primary" href={`tel:+1${l.phone.replace(/\D/g, '').slice(-10)}`}>Call {phoneText(l.phone)}</a>}
          {l.phone && !s.stopTexts && <a className="button" href={`sms:+1${l.phone.replace(/\D/g, '').slice(-10)}`}>Text</a>}
          {l.email && <a className="button" href={`mailto:${l.email}`}>Email</a>}
        </div>
        <div className="chips nl-log">
          <button disabled={busy} onClick={() => go('no_answer')}>No answer</button>
          <button disabled={busy} onClick={() => go('talked')}>Talked</button>
          {!s.stopTexts && <button disabled={busy} onClick={() => go('texted')}>Texted</button>}
          <button disabled={busy} onClick={() => go('booked')}>Booked</button>
          <button disabled={busy} onClick={() => setAsk(!ask)}>Not a fit</button>
        </div>
      </>}
      {ask && (
        <form className="nl-ask" onSubmit={e => { e.preventDefault(); if (why.trim()) void go('not_fit', why.trim()); }}>
          <input autoFocus value={why} onChange={e => setWhy(e.target.value)} placeholder="Why? For example: out of our area" />
          <button className="primary" disabled={busy || !why.trim()}>Close lead</button>
        </form>
      )}
      {err && <p className="warn-text small">{err}</p>}
      <button className="link small" onClick={() => setOpen(!open)}>{open ? 'Hide details' : `History (${l.touches.length}), owner and next call`}</button>
      {open && (
        <div className="nl-more">
          <ul className="small">
            {l.touches.length === 0 && <li className="muted">Nothing found in Podium, office@ or FieldRoutes.</li>}
            {[...l.touches].reverse().map(t => <li key={t.id} className={t.auto ? 'muted' : ''}><span className="nl-when">{when(t.at)}</span> {touchText(t)}</li>)}
          </ul>
          {!done ? (
            <div className="nl-set">
              <label className="small">Owner
                <select disabled={busy} value={s.owner ?? ''} onChange={e => go('owner', e.target.value)}>
                  <option value="">No owner yet</option>{owners.map(o => <option key={o}>{o}</option>)}
                </select>
              </label>
              <label className="small">Next call
                <input type="date" disabled={busy} min={today} value={s.nextOn ?? ''} onChange={e => e.target.value && go('next', at9(e.target.value))} />
              </label>
              <button disabled={busy} onClick={() => go('next', at9(addDays(today, 1)))}>Tomorrow</button>
              <button disabled={busy} onClick={() => go('next', at9(addDays(today, 7)))}>In a week</button>
            </div>
          ) : !l.booked && <button disabled={busy} onClick={() => go('open')}>Put back on the list</button>}
        </div>
      )}
    </section>
  );
}

function Numbers({ data }: { data: NewLeadsData }) {
  const n = useMemo(() => bySource(data.leads), [data]);
  const row = (r: (typeof n)['total'], total = false) => (
    <tr key={r.channel} className={total ? 'total-row' : ''}>
      <td>{r.channel}</td><td>{r.leads}</td><td>{r.medianMin == null ? 'Too few' : span(r.medianMin)}</td><td>{r.bookedPct}%</td>
      <td className={r.untouched ? 'warn-text' : ''}>{r.untouched}</td><td>{r.booked}</td><td>{r.reached}</td>
    </tr>
  );
  return (
    <>
      <p className="small muted">Homeowner leads from the last 45 days, one per person. Agents, property managers and staff are left out. Automatic emails and AI texts do not count as contact; a booked visit does.</p>
      <div className="table-wrap">
        <table className="score nl-table">
          <thead><tr><th>Source</th><th>Leads</th><th title="Half were faster than this, half slower">First contact</th><th>Booked %</th><th>No contact</th><th>Booked</th><th>Contacted</th></tr></thead>
          <tbody>{n.rows.map(r => row(r))}{row(n.total, true)}</tbody>
        </table>
      </div>
      <ul className="small muted" style={{ paddingLeft: 18 }}>
        <li>First contact is the middle lead: half were faster, half slower. It is timed only on leads that came in on their own. When the office types a lead in, they are usually already on the phone.</li>
        <li>"Too few" means fewer than 3 leads came in on their own.</li>
        <li>Nights and weekends count in the wait.</li>
        <li>Calls and texts from a personal cell, and email from someone's own mailbox, are not seen unless they tap a button here or copy office@.</li>
      </ul>
    </>
  );
}
