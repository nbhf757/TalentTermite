import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, Clock, CornerUpLeft, Eye, MessageSquare, Phone, RotateCcw, Star } from 'lucide-react';
import { behind, touchText, type Touch } from '../lib/newLeads';
import { alsoWorking,
  aiNote, autoText, bestHand, callAct, compare, drawCard, loadCallList, loadHistory, matches, otherText, owed, phoneText, quickDates, whyOpen, LOST_REASONS, RANKING, RANKS, SOURCE, SUITS, textDraft,
  type CallAction, type CallListData, type Card, type Customer, type Rank, type Reason, type RepStat,
} from '../lib/callList';
import './CallList.css';

const usd = (n: number | null) => (n == null ? '' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));
const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (s: string | null) => (s ?? '').trim().split(/\s+/)[0] || 'them';
const ICON: Partial<Record<Reason, typeof Phone>> = { waiting: CornerUpLeft, date: CalendarDays, opened: Eye, top: Star, claimed: RotateCcw };

type Act = (c: Customer, a: CallAction, day?: string | null, note?: string | null) => Promise<boolean>;
type Sheet = 'result' | 'next' | 'write' | 'date' | 'lost';

/** Calls (Nathan 2026-12-29). A rep gets one customer at a time, phone first; managers and admins get every rep and everyone who has waited too long. */
export default function CallList({ preview, onAct }: { preview?: CallListData; onAct?: (key: string, a: CallAction, day?: string | null, note?: string | null) => CallListData }) {
  const [data, setData] = useState<CallListData | null>(preview ?? null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'today' | 'team' | 'pool' | 'game'>(preview?.access === 'all' ? 'team' : 'today');
  const load = useCallback(async () => {
    if (preview) return;
    try { const d = await loadCallList(); setData(d); setErr(''); } catch (e) { setErr((e as Error).message); }
  }, [preview]);
  useEffect(() => {
    if (preview) return;
    void loadCallList().then(d => { setData(d); if (d.access === 'all') setTab('team'); }, e => setErr((e as Error).message));
    const t = setInterval(() => { if (!document.hidden) void load(); }, 120_000);
    return () => clearInterval(t);
  }, [load, preview]);
  const act: Act = async (c, a, d, note) => {
    setErr('');
    try { if (preview) { if (onAct) setData(onAct(c.key, a, d, note)); } else { await callAct(c.key, a, d, note); await load(); } return true; }
    catch (e) { setErr((e as Error).message); return false; }
  };
  if (!data) return <p className={err ? 'warn-text' : 'muted'}>{err || 'Loading your calls…'}</p>;
  const mine = data.reps.find(r => r.rep === data.me), late = behind(data.sync, Date.now());
  return (
    <div className="screen cl">
      <div className="cl-tabs" role="group" aria-label="Calls">
        {data.access === 'all' && <button aria-pressed={tab === 'team'} onClick={() => setTab('team')}>All reps</button>}
        {data.access === 'own' && <button aria-pressed={tab === 'today'} onClick={() => setTab('today')}>Today</button>}
        <button aria-pressed={tab === 'pool'} onClick={() => setTab('pool')}>Older jobs{data.pool.length ? ` (${data.pool.length})` : ''}</button>
        <button aria-pressed={tab === 'game'} onClick={() => setTab('game')}>Game</button>
      </div>
      {err && <p className="warn-text" role="alert">{err}</p>}
      {!preview && late.length > 0 && <p className="small warn-text">Not up to date: {late.join(', ')}. Recent calls may be missing.</p>}
      {!data.on && <p className="small muted">Preview. Reps can’t see this yet, and no points or cards are given.</p>}
      {tab === 'pool' ? <Pool data={data} mine={mine} act={act} onTaken={() => setTab('today')} /> : tab === 'game' ? <Game data={data} mine={mine} onDrawn={load} canDraw={!preview && data.on} /> : tab === 'team' ? <Team data={data} act={act} /> : <Today data={data} mine={mine} act={act} onGame={() => setTab('game')} />}
    </div>
  );
}

function Why({ c }: { c: Customer }) {
  const I = ICON[c.reason] ?? Clock;
  return <span className={`cl-why ${c.reason}`}><I size={16} aria-hidden="true" />{c.why}</span>;
}

function History({ c }: { c: Customer }) {
  const [rows, setRows] = useState<Touch[] | null>(null), [err, setErr] = useState('');
  useEffect(() => { let live = true; loadHistory(c.key).then(r => live && setRows(r), e => live && setErr((e as Error).message)); return () => { live = false; }; }, [c.key]);
  if (err) return <p className="small warn-text">{err}</p>;
  if (!rows) return <p className="small muted">Loading…</p>;
  if (!rows.length) return <p className="small muted">No calls, texts or emails found since it was sent.</p>;
  return <ul className="cl-hist">{rows.slice(0, 30).map(t => <li key={t.id}><span className="muted">{when(t.at)}</span> {touchText(t)}</li>)}</ul>;
}

function Today({ data, mine, act, onGame }: { data: CallListData; mine?: RepStat; act: Act; onGame: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const list = data.customers.filter(c => c.today), due = list.filter(c => c.bucket === 'due'), done = list.filter(c => c.bucket === 'done'), checking = list.filter(c => c.bucket === 'checking');
  // The customer stays up while the result is being filled in, even after the first tap marks them called.
  const cur = (sheet ? data.customers.find(c => c.key === picked) : null) ?? due.find(c => c.key === picked) ?? due[0];
  const need = data.customers.filter(c => c.needs_date && c.rep === data.me);
  const later = data.customers.filter(c => c.bucket === 'later' && c.callback_on && c.callback_on > data.today).sort((a, b) => a.callback_on!.localeCompare(b.callback_on!));
  const total = due.length + checking.length + done.length;
  return (<>
    <header className="cl-head">
      <div><h2>{due.length ? `${due.length} to call today` : checking.length ? 'Checking Podium for your calls' : done.length ? 'All called' : 'Nobody to call today'}</h2>
        <p>{due.length ? `${done.length} of ${total} done. Finish the list to draw a card.` : checking.length ? 'This takes about 15 minutes. Your card is ready once they show up.' : done.length ? `${usd(done.reduce((s, c) => s + (c.amount ?? 0), 0))} in open work got a call today.` : 'New customers show up as they come due.'}</p></div>
      <div className="cl-pts"><b>{mine?.points ?? 0}</b>points this week</div>
      <div className="cl-segs" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < done.length ? 'd' : i < done.length + checking.length ? 'w' : i === done.length + checking.length ? 'n' : ''} />)}</div>
    </header>
    {need.length > 0 && !sheet ? <article className="cl-now cl-need"><h3>Set a follow-up date</h3><p className="muted">Every call that doesn’t close needs one before your next call.</p>
      {need.map(c => <button key={c.key} className="cl-q date" onClick={() => { setPicked(c.key); setSheet('next'); }}><span className="cl-n"><CalendarDays size={20} aria-hidden="true" /></span><span><b>{c.customer}</b><small>{c.why}</small></span><b>{usd(c.amount)}</b></button>)}</article>
    : cur ? <article className="cl-now">
      <Why c={cur} />
      {cur.claim === 'missing' && <p className="warn-text">Podium shows no call to {first(cur.customer)} today, so this one isn’t counted yet. Call from Podium.</p>}
      <h3>{cur.customer || 'No name'}</h3>
      <p className="muted">{[cur.address, cur.city].filter(Boolean).join(', ')}</p>
      <dl><div><dt>proposal</dt><dd>{usd(cur.amount)}</dd></div><div><dt>since you talked</dt><dd>{cur.days} {cur.days === 1 ? 'day' : 'days'}</dd></div><div><dt>calls, texts, emails</dt><dd>{cur.calls}, {cur.texts}, {cur.emails}</dd></div></dl>
      {cur.callback_note && <p><b>Note:</b> {cur.callback_note}</p>}
      {cur.note && <p className="warn-text"><b>FieldRoutes note:</b> {cur.note}</p>}
      {cur.work && <p className="cl-work">{cur.work}</p>}
      <p className="small muted">Sent {day(cur.sent_at)} from {cur.sources.map(s => SOURCE[s] ?? s).join(' and ')}{cur.proposals > 1 ? `, ${cur.proposals} versions` : ''}. {cur.url && <a href={cur.url} target="_blank" rel="noreferrer">Open the proposal</a>}</p>
      {cur.phone ? <p className="cl-num">{phoneText(cur.phone)}</p> : <p className="warn-text">No phone number on file. Look in FieldRoutes{cur.email ? `, or email ${cur.email}` : ''}.</p>}
      {autoText(cur, data.today) && <p className="small cl-auto"><MessageSquare size={16} aria-hidden="true" />{autoText(cur, data.today)}</p>}
      {aiNote(cur, data.ai_text_after) && <p className="small cl-auto"><MessageSquare size={16} aria-hidden="true" />{aiNote(cur, data.ai_text_after)}</p>}
      {(cur.big || cur.other_who) && <p className="small cl-auto"><Phone size={16} aria-hidden="true" />{[cur.big ? 'Corry calls this one too.' : null, otherText(cur, data.today)].filter(Boolean).join(' ')}</p>}
      <button className="cl-call" onClick={() => { if (cur.phone) void navigator.clipboard?.writeText(phoneText(cur.phone)).catch(() => {}); setPicked(cur.key); setSheet('result'); }}><Phone size={22} aria-hidden="true" />{cur.phone ? 'Call in Podium' : 'Log a call'}</button>
      {cur.phone && <p className="small muted cl-c">Copies the number. Only calls made in Podium count.</p>}
      <details key={cur.key}><summary>Every call, text and email</summary><History c={cur} /></details>
    </article> : done.length > 0 && !checking.length && <article className="cl-now cl-c"><h3>List finished</h3><button className="cl-call" onClick={onGame}>See my hand</button></article>}
    {sheet && cur && <ResultSheet key={cur.key} c={cur} step={sheet} setStep={setSheet} data={data} act={act} onClose={() => { setSheet(null); setPicked(null); }} />}
    {due.length > 1 && <section><h3>Up next</h3>{due.filter(c => c !== cur).map(c => <button key={c.key} className={`cl-q ${c.reason}`} onClick={() => { setPicked(c.key); scrollTo({ top: 0 }); }}>
      <span className="cl-n">{c.days}<small>days</small></span><span><b>{c.customer}</b><small>{c.why}</small></span><b>{usd(c.amount)}</b></button>)}</section>}
    {checking.length > 0 && <section><h3>Checking Podium</h3>{checking.map(c => <div key={c.key} className="cl-q"><span className="cl-n"><Clock size={18} aria-hidden="true" /></span><span><b>{c.customer}</b><small>{c.why}</small></span><b>{usd(c.amount)}</b></div>)}</section>}
    {done.length > 0 && <section><h3>Called today</h3>{done.map(c => <div key={c.key} className="cl-q done"><span className="cl-n">✓</span><span><b>{c.customer}</b><small>{c.why}{c.callback_on && c.callback_on > data.today ? `, follow up ${day(c.callback_on)}` : ''}</small></span><b>{usd(c.amount)}</b></div>)}</section>}
    {later.length > 0 && <section><h3>Follow-up dates</h3>{later.map(c => <div key={c.key} className="cl-q"><span className="cl-n sm">{day(c.callback_on!)}</span><span><b>{c.customer}</b><small>{c.callback_note}</small></span><b>{usd(c.amount)}</b></div>)}</section>}
  </>);
}

function Pool({ data, mine, act, onTaken }: { data: CallListData; mine?: RepStat; act: Act; onTaken: () => void }) {
  const [busy, setBusy] = useState(''), [rank, setRank] = useState<Rank | null>(null), [all, setAll] = useState(false), p = data.pool_rules, times = p.times === 2 ? 'double' : `${p.times} times`;
  const n = (r: Rank) => data.pool.filter(c => c.rank === r).length, rows = data.pool.filter(c => !rank || c.rank === rank), shown = all ? rows : rows.slice(0, 25);
  return (<>
    <h2>{data.pool.length ? `${data.pool.length} older ${data.pool.length === 1 ? 'job' : 'jobs'} any rep can take` : 'No older jobs right now'}</h2>
    <p className="muted">Take one and your points count {times}: {data.points.talk * p.times} for a conversation, {data.points.visit * p.times} for a visit, {data.points.signed * p.times} for a signed job. Call from Podium within {p.hold_days} days or the customer goes back.</p>
    <details className="cl-rules"><summary>How customers get here</summary><p>Your own list goes back {p.own_days} days. Older proposals come here, and so does any customer {p.wait_days} days after they’re marked lost. Some older ones stay with their rep: a visit or follow-up date is set, the rep called in the last {p.open_idle_days} days, or the customer wrote or called and is waiting on an answer. Talent AI texts many of these customers too. The biggest jobs come first, then the size of the job times the chance it closes.</p></details>
    {data.pool.length > 0 && <div className="cl-ranks" role="group" aria-label="Show">
      <button aria-pressed={!rank} onClick={() => { setRank(null); setAll(false); }}>All</button>
      {RANKING.filter(n).map(r => <button key={r} aria-pressed={rank === r} onClick={() => { setRank(rank === r ? null : r); setAll(false); }}>{r} ({n(r)})</button>)}</div>}
    {shown.map(c => <article key={c.key} className="cl-pool"><div><h3>{c.customer || 'No name'}</h3><b>{usd(c.amount)}</b></div>
      <p><span className={`cl-rank ${c.rank === 'Long shot' ? 'long' : c.rank.toLowerCase()}`}>{c.rank}</span> {c.why.charAt(0).toUpperCase() + c.why.slice(1)}</p>
      <p className="muted">{[c.city, whyOpen(c, p)].filter(Boolean).join('. ')}</p>{c.work && <p className="cl-work">{c.work}</p>}
      {alsoWorking(c, data.today) && <p className="small cl-auto"><Phone size={16} aria-hidden="true" />{alsoWorking(c, data.today)}</p>}
      {c.no_phone && <p className="small warn-text">No phone number on file. Look in FieldRoutes first.</p>}
      {mine && (c.mine ? <p className="small muted">You had this one. It’s another rep’s turn.</p>
        : <button className="primary" disabled={!!busy} onClick={async () => { setBusy(c.key); const ok = await act({ key: c.key } as Customer, 'claim'); setBusy(''); if (ok) onTaken(); }}>{busy === c.key ? 'Taking…' : c.own ? 'Keep this customer (normal points)' : 'Take this customer'}</button>)}</article>)}
    {rows.length > shown.length && <button onClick={() => setAll(true)}>Show all {rows.length}</button>}
  </>);
}

function ResultSheet({ c, step, setStep, data, act, onClose }: { c: Customer; step: Sheet; setStep: (s: Sheet) => void; data: CallListData; act: Act; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [date, setDate] = useState(plus(data.today, 7)), [note, setNote] = useState(''), [copied, setCopied] = useState(false);
  const cells = Math.max(0, data.cell_per_week - (data.reps.find(r => r.rep === data.me)?.cells ?? 0));
  const name = first(c.customer), draft = textDraft(c, data.me);
  const mult = c.bonus ? data.pool_rules.times : 1;
  const far = date > plus(data.today, data.too_old_days);
  const run = async (a: CallAction, next: Sheet | null, d?: string, n?: string) => { setBusy(true); const ok = await act(c, a, d, n); setBusy(false); if (ok) { if (next) setStep(next); else onClose(); } };
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [onClose]);
  const box = (title: string, body: ReactNode) => <div className="cl-sheet" onClick={e => { if (e.target === e.currentTarget) onClose(); }}><div role="dialog" aria-modal="true" aria-label={title}><h3>{title}</h3>{body}</div></div>;
  if (step === 'result') return box(`How did the call with ${name} go?`, <>
    <p className="muted">{c.phone ? `${phoneText(c.phone)} is copied. ` : ''}The app checks Podium for the call, usually within 15 minutes. Without one, {name} comes back to your list. {Math.round(data.talk_seconds / 60)} minutes or more earns a point.</p>
    <button disabled={busy} onClick={() => run('talked', 'next')}>We talked</button>
    <button disabled={busy} onClick={() => run('no_answer', 'write')}>No answer or voicemail</button>
    {data.cell_per_week > 0 && <button disabled={busy || !cells} onClick={() => run('talked_cell', 'next')}>We talked on my cell<em>{cells ? `${cells} left this week, no point` : 'Used this week'}</em></button>}
    <button className="cl-plain" onClick={onClose}>I didn’t call</button></>);
  if (step === 'next') return box(`What happens next with ${name}?`, <>
    {!c.sources.every(s => s === 'app') && <button disabled={busy} onClick={() => run('signed', null)}>Signed the proposal<em>+{data.points.signed * mult} points</em></button>}
    <button onClick={() => setStep('date')}>Follow up on a date</button>
    <button onClick={() => setStep('date')}>Booked a visit, then follow up<em>+{data.points.visit * mult} when it’s in FieldRoutes</em></button>
    <button onClick={() => setStep('lost')}>Said no, mark it lost</button></>);
  if (step === 'date') return box(`When will you follow up with ${name}?`, <>
    <p className="muted">{name} comes back to your list that day. If there’s no Podium call by the next morning, John gets an email.</p>
    {quickDates(data.today).map(q => <button key={q.day} disabled={busy} onClick={() => run('callback', null, q.day, note)}>{q.label}</button>)}
    <label>Another date<input type="date" value={date} min={plus(data.today, 1)} max={plus(data.today, 365)} onChange={e => setDate(e.target.value)} /></label>
    <label>{far ? `Why more than ${data.too_old_days} days out?` : 'Note (optional)'}<input value={note} maxLength={300} placeholder="Out of town until January" onChange={e => setNote(e.target.value)} /></label>
    <button className="primary" disabled={busy || !date || (far && !note.trim())} onClick={() => run('callback', null, date, note)}>Save the date</button>
    <button className="cl-plain" onClick={() => setStep('next')}>Back</button></>);
  if (step === 'lost') return box(`Why was ${name} lost?`, <>
    {LOST_REASONS.map(x => <button key={x} disabled={busy} onClick={() => run('lost', null, undefined, x)}>{x}</button>)}
    <label>Something else<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
    <button className="primary" disabled={busy || !note.trim()} onClick={() => run('lost', null, undefined, note)}>Mark it lost</button>
    <button className="cl-plain" onClick={onClose}>Cancel</button></>);
  return box(`Leave ${name} something in writing`, <>
    {c.stop_texts ? <p className="warn-text">{name} texted STOP. Don’t text.</p> : <p className="cl-draft">{draft}</p>}
    {!c.stop_texts && <button onClick={() => { void navigator.clipboard?.writeText(draft).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Copied. Paste it in Podium' : 'Copy it to text from Podium'}</button>}
    <button className="primary" onClick={() => setStep('date')}>Set the follow-up date</button>
    <button className="cl-plain" onClick={() => setStep('next')}>Something else happened</button></>);
}

function Team({ data, act }: { data: CallListData; act: Act }) {
  const [rep, setRep] = useState<string | null>(null), [all, setAll] = useState(false), [open, setOpen] = useState<string | null>(null);
  const old = data.customers.filter(c => c.days > data.too_old_days && c.bucket === 'due').sort((a, b) => b.days - a.days);
  const rows = old.filter(c => !rep || c.rep === rep), shown = all ? rows : rows.slice(0, 25);
  const later = data.customers.filter(c => c.reason === 'date_later' && (!rep || c.rep === rep)).sort((a, b) => a.callback_on!.localeCompare(b.callback_on!));
  const missed = data.customers.filter(c => c.alert === 'date' && (!rep || c.rep === rep)).sort((a, b) => a.callback_on!.localeCompare(b.callback_on!));
  const sum = (f: (r: RepStat) => number) => data.reps.reduce((s, r) => s + f(r), 0);
  const nobody = data.customers.filter(c => !data.reps.some(r => r.rep === c.rep)).length;
  return (<>
    <h2>{old.length} {old.length === 1 ? 'customer has' : 'customers have'} gone more than {data.too_old_days} days without a conversation</h2>
    <div className="cl-big"><div className="hot"><b>{usd(old.reduce((s, c) => s + (c.amount ?? 0), 0))}</b>in work past {data.too_old_days} days</div><div><b>{sum(r => r.done)}</b>customers called today</div>
      <div><b>{sum(r => r.talks)}</b>conversations today</div><div><b>{sum(r => r.points)}</b>points this week</div></div>
    <section><h3>Today’s lists</h3>
      {data.reps.map(r => { const goal = Math.max(r.done, Math.min(data.per_day, r.done + r.checking + r.due)); return (
        <button key={r.rep} className="cl-rep" aria-pressed={rep === r.rep} onClick={() => { setRep(rep === r.rep ? null : r.rep); setAll(false); }}>
          <b>{r.rep}</b><span className="cl-dots" aria-hidden="true">{Array.from({ length: goal }, (_, i) => <i key={i} className={i < r.talks ? 't' : i < r.done ? 'a' : ''} />)}</span>
          <span>{r.done} of {goal} called{r.cells ? `, ${r.cells} by cell this week` : ''}</span><span className={r.old ? 'late' : 'muted'}>{r.old ? `${r.old} past ${data.too_old_days} days` : 'None too old'}</span></button>); })}
      <p className="small muted cl-key"><span><i className="t" />Talked</span><span><i className="a" />Tried, no answer</span><span><i />Not called yet</span></p>
      {nobody > 0 && <p className="small warn-text">{nobody} open {nobody === 1 ? 'customer belongs' : 'customers belong'} to someone who isn’t on the call list.</p>}
    </section>
    {missed.length > 0 && <section><h3>Missed follow-up dates</h3>{missed.map(c => <div key={c.key} className="cl-q old"><span className="cl-n sm">{day(c.callback_on!)}</span><span><b>{c.customer}</b><small>{c.rep}, no Podium call since</small></span><b>{usd(c.amount)}</b></div>)}</section>}
    <section><h3>Waiting too long{rep ? `: ${rep}` : ''}</h3>
      {rep && <button onClick={() => setRep(null)}>Show every rep</button>}
      {shown.map(c => <div key={c.key} className="cl-row"><span className="cl-old">{c.days}<small>days</small></span>
        <button className="cl-name" aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)}><b>{c.customer}</b><small>{[c.city, c.rep].filter(Boolean).join(', ')}</small></button>
        <b>{usd(c.amount)}</b><span className="small">{`${c.calls} calls, ${c.texts} texts, ${c.emails} emails`}</span>
        <span className="cl-acts"><button disabled={c.reason === 'top'} onClick={() => act(c, 'top')}>{c.reason === 'top' ? 'At the top' : 'Move to top'}</button>
          <select aria-label={`Rep for ${c.customer}`} value={c.rep ?? ''} onChange={e => act(c, 'move', null, e.target.value)}>{!data.reps.some(r => r.rep === c.rep) && <option value={c.rep ?? ''}>{c.rep ?? 'No rep'}</option>}{data.reps.map(r => <option key={r.rep}>{r.rep}</option>)}</select></span>
        {open === c.key && <div className="cl-more"><p>{c.phone ? phoneText(c.phone) : 'No phone number'}{c.email ? `, ${c.email}` : ''}</p><History c={c} /></div>}</div>)}
      {!rows.length && <p className="muted">Nobody is past the limit.</p>}
      {rows.length > shown.length && <button onClick={() => setAll(true)}>Show all {rows.length}</button>}</section>
    {later.length > 0 && <section><h3>Follow-up dates coming up</h3>{later.map(c => <div key={c.key} className="cl-q"><span className="cl-n sm">{day(c.callback_on!)}</span><span><b>{c.customer}</b><small>{[c.rep, c.callback_note].filter(Boolean).join(': ')}</small></span><b>{usd(c.amount)}</b></div>)}</section>}
  </>);
}

const PlayingCard = ({ c, on, big }: { c: Card; on?: boolean; big?: boolean }) => <span className={`cl-card${c[1] % 2 ? ' r' : ''}${on ? ' on' : ''}${big ? ' big' : ''}`}>{RANKS[c[0]] ?? c[0]}<br />{SUITS[c[1]]}</span>;
function Hand({ cards }: { cards: Card[] }) {
  const h = useMemo(() => bestHand(cards), [cards]);
  return <div className="cl-hand">{cards.map(c => <PlayingCard key={c.join()} c={c} on={h.used.some(u => u[0] === c[0] && u[1] === c[1])} />)}</div>;
}

function Game({ data, mine, onDrawn, canDraw }: { data: CallListData; mine?: RepStat; onDrawn: () => Promise<void>; canDraw: boolean }) {
  const [card, setCard] = useState<Card | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const month = new Date(`${data.today}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  const due = mine && canDraw ? owed(mine, data.per_day) : [];
  const ranked = [...data.reps].sort((a, b) => compare(bestHand(b.cards).score, bestHand(a.cards).score)), max = Math.max(1, ...data.reps.map(r => r.points));
  const draw = async () => { setBusy(true); setErr(''); try { setCard(await drawCard(due[0])); await onDrawn(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  return (<>
    {mine && <section className="cl-panel"><h3>My {month} hand: {bestHand(mine.cards).name}</h3><Hand cards={mine.cards} />
      {card && <div className="cl-c" role="status"><p>You drew:</p><PlayingCard c={card} big /></div>}
      {due.length > 0 && <button className="cl-call" disabled={busy} onClick={draw}>{due[0] === 'list' ? 'Draw your card' : 'Draw your conversation card'}</button>}
      {err && <p className="warn-text">{err}</p>}
      <p className="small muted">Finish the day’s list for a card. Two conversations in Podium in one day earn a second one. The best five cards at the end of {month} win.</p></section>}
    <section className="cl-panel"><h3>This week’s matches</h3>{matches(data.reps, data.today).map(m => <div key={m.a.rep} className="cl-match"><span>{m.a.rep}</span><b>{m.a.points} to {m.b ? m.b.points : m.house}</b><span>{m.b?.rep ?? 'The house'}</span></div>)}
      <p className="small muted">New opponents every Monday. The house scores last week’s team average.</p></section>
    <section className="cl-panel"><h3>Points this week</h3>{[...data.reps].sort((a, b) => b.points - a.points).map(r => <div key={r.rep} className={`cl-race${r === mine ? ' me' : ''}`}><span>{r.rep}</span><i><u style={{ width: `${(r.points / max) * 100}%` }} /></i><b>{r.points}</b></div>)}
      <p className="small muted">Conversation {data.points.talk}, visit booked {data.points.visit}, signed job {data.points.signed}. Customers you win back count {data.pool_rules.times === 2 ? 'double' : `${data.pool_rules.times} times`}. Dials earn nothing. Only calls made in Podium count, except {data.cell_per_week === 1 ? 'one cell call' : `${data.cell_per_week} cell calls`} a week that {data.cell_per_week === 1 ? 'clears' : 'clear'} the list but {data.cell_per_week === 1 ? 'earns' : 'earn'} no point.</p></section>
    <section className="cl-panel"><h3>{month} hands</h3>{ranked.map(r => <div key={r.rep} className="cl-hrow"><span><b>{r.rep}</b><small>{bestHand(r.cards).name}</small></span><Hand cards={r.cards} /></div>)}</section>
  </>);
}
