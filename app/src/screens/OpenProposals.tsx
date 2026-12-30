import { LOST_REASONS } from '../lib/callList';
import { useEffect, useState } from 'react';
import { addDays, ageDays, duration, followUpState, followUpText, loadOpenProposals, loadViews, viewText, viewWhen, markLost, recordSigned, resendProposal, resendText, setFollowUp, STALE_DAYS, summarize, todayET, VOID_REASONS, voidProposal, type OpenRow, type ViewRow } from '../lib/openProposals';
import { METHOD_LABEL, money as $, type PaymentMethod } from '../lib/proposalDoc';
import FollowUps from '../components/FollowUps';
import { restartFollowUps } from '../lib/followups';
import { deleteProposalDraft, loadProposalDrafts, type DraftRow } from '../lib/proposalDrafts';

/** Saved, unsigned proposals, oldest first. Reopen one to get it signed, or mark it lost. */
export default function OpenProposals({ onOpen, onDuplicate, onOpenDraft, onDuplicateDraft, onClose }: { onOpen: (r: OpenRow) => void; onDuplicate: (r: OpenRow) => void; onOpenDraft: (r: DraftRow) => void; onDuplicateDraft: (r: DraftRow) => void; onClose?: () => void }) {
  const [rows, setRows] = useState<OpenRow[] | null>(null);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [err, setErr] = useState('');
  const [losing, setLosing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [voiding, setVoiding] = useState<string | null>(null);
  const [voidWhy, setVoidWhy] = useState('');
  // One box open at a time: re-send, follow-up, signed outside, or the list of opens.
  const [box, setBox] = useState<{ id: string; kind: 'resend' | 'follow' | 'views' | 'signed' } | null>(null);
  const [email, setEmail] = useState('');
  const [fuDate, setFuDate] = useState('');
  const [fuNote, setFuNote] = useState('');
  const [sigFile, setSigFile] = useState<File | null>(null);
  const [signer, setSigner] = useState('');
  const [sigDate, setSigDate] = useState('');
  const [sigPay, setSigPay] = useState<PaymentMethod>('');
  const [filed, setFiled] = useState('');
  const [views, setViews] = useState<ViewRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [fuKey, setFuKey] = useState(0); // reloads the follow-up drafts after a change below
  const [done, setDone] = useState<{ id: string; text: string } | null>(null);
  const today = todayET();

  const openBox = (r: OpenRow, kind: 'resend' | 'follow' | 'views' | 'signed') => {
    setLosing(null); setVoiding(null); setDone(null); setFiled('');
    if (box?.id === r.id && box.kind === kind) { setBox(null); return; }
    setBox({ id: r.id, kind });
    if (kind === 'resend') setEmail(r.email);
    if (kind === 'follow') { setFuDate(r.follow_up_on ?? ''); setFuNote(r.follow_up_note ?? ''); }
    if (kind === 'signed') { setSigFile(null); setSigner(''); setSigDate(''); setSigPay(''); }
    if (kind === 'views') { setViews(null); loadViews(r.id).then(setViews).catch(e => setErr((e as Error).message)); }
  };
  const doResend = async (r: OpenRow) => {
    setBusy(true); setErr('');
    try { const to = await resendProposal(r.id, email); setBox(null); setDone({ id: r.id, text: `Sent to ${to}. The old link no longer works.` }); load(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const doSigned = async (r: OpenRow) => {
    if (!sigFile) return;
    setBusy(true); setErr('');
    try {
      const notes = await recordSigned(r.id, { file: sigFile, signer, signedOn: sigDate, method: sigPay });
      setBox(null); setFiled([`#${r.number} is marked signed. ${r.rep || 'The rep'}, Lindsey and John are being emailed.`, ...notes].join(' ')); load();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const saveFollow = async (r: OpenRow, on: string | null) => {
    setBusy(true); setErr('');
    try { await setFollowUp(r.id, on, fuNote); setBox(null); load(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const load = () => {
    setErr(''); setFuKey(k => k + 1); loadOpenProposals().then(setRows).catch(e => setErr((e as Error).message));
    loadProposalDrafts().then(setDrafts).catch(() => setDrafts([]));
  };
  const dropDraft = async (d: DraftRow) => {
    if (!window.confirm(`Delete the draft for ${d.customer}? This cannot be undone.`)) return;
    try { await deleteProposalDraft(d.id); load(); } catch (e) { setErr((e as Error).message); }
  };
  useEffect(load, []);

  const lose = async (id: string) => {
    try { await markLost(id, reason); setLosing(null); setReason(''); load(); }
    catch (e) { setErr((e as Error).message); }
  };

  const doVoid = async (id: string) => {
    try { await voidProposal(id, voidWhy); setVoiding(null); setVoidWhy(''); load(); }
    catch (e) { setErr((e as Error).message); }
  };

  const s = rows ? summarize(rows) : null;
  return (
    <div className="screen">
      {onClose && ( // no header when shown inside Sales, which has its own
        <div className="row-between">
          <h2>Open proposals</h2>
          <button onClick={onClose}>Back</button>
        </div>
      )}
      {err && <p className="warn small">{navigator.onLine ? err : "You're offline. Open proposals load when you have signal."}</p>}
      {filed && <p className="small ok-text">{filed}</p>}
      {!rows && !err && <p className="muted">Loading…</p>}
      {s && (
        <p className="small">
          {s.count} open, {$(s.value)} total.{' '}
          {s.stale > 0 ? <strong className="warn-text">{s.stale} open more than {STALE_DAYS} days.</strong> : `None open more than ${STALE_DAYS} days.`}
          {s.due > 0 && <> <strong>{s.due} follow-up{s.due === 1 ? '' : 's'} due.</strong></>}
        </p>
      )}
      <FollowUps reload={fuKey} onChange={load} />
      {drafts.length > 0 && (<>
        <h3>Drafts ({drafts.length})</h3>
        <p className="small muted" style={{ marginTop: 0 }}>Saved with "Save draft". Not sent to the customer, the office or FieldRoutes yet.</p>
        {drafts.map(d => (
          <section key={d.id} className="card open-row draft-row">
            <div className="row-between"><strong>{d.customer}</strong><span className="draft-tag">DRAFT</span></div>
            {d.address && <div className="small muted">{d.address}</div>}
            <div className="small">{d.rep && <>{d.rep} · </>}Saved {new Date(d.updated_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} on {d.step}</div>
            <div className="chips">
              <button className="primary" onClick={() => onOpenDraft(d)}>Continue</button>
              <button onClick={() => onDuplicateDraft(d)}>Duplicate</button>
              <button onClick={() => dropDraft(d)}>Delete</button>
            </div>
          </section>
        ))}
        <h3>Sent, not signed</h3>
      </>)}
      {s && s.count === 0 && <p className="muted">No open proposals. Proposals saved with "Save, not signed yet" show up here.</p>}
      {s?.rows.map(r => {
        const age = ageDays(r.sent_at);
        return (
          <section key={r.id} className={`card open-row${age > STALE_DAYS ? ' stale' : ''}`}>
            <div className="row-between">
              <strong>#{r.number} {r.customer}</strong>
              <span>{$(r.total)}</span>
            </div>
            <div className="small muted">{r.address}</div>
            <div className="small">
              {r.rep && <>{r.rep} · </>}
              <span className={age > STALE_DAYS ? 'warn-text' : ''}>{age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'} open`}</span>
            </div>
            {viewText(r) && (
              <div className="small muted">
                {viewText(r)}
                {r.view_count > 0 && <> · <button className="linkish" onClick={() => openBox(r, 'views')}>{box?.id === r.id && box.kind === 'views' ? 'Hide' : 'Each open'}</button></>}
              </div>
            )}
            {resendText(r) && <div className="small muted">{resendText(r)}</div>}
            {r.follow_up_on && (
              <div className={`small follow-up ${followUpState(r.follow_up_on, today)}`}>
                {followUpText(r.follow_up_on, today)}{r.follow_up_note && <>: {r.follow_up_note}</>}
              </div>
            )}
            {r.last_followup_at && <div className="small muted">Follow-up sent {viewWhen(r.last_followup_at)}</div>}
            {(r.followups_off || r.customer_replied_at) && (
              <div className="small">
                {r.customer_replied_at ? <strong>They wrote to office@ {viewWhen(r.customer_replied_at)}. Follow-ups paused.</strong> : 'Follow-ups stopped.'}{' '}
                <button className="linkish" onClick={() => restartFollowUps(r.id).then(load).catch(e => setErr((e as Error).message))}>Start again</button>
              </div>
            )}
            {done?.id === r.id && <div className="small ok-text">{done.text}</div>}
            <div className="chips">
              <button disabled={!r.app_draft} title={r.app_draft ? '' : 'Saved before reopening was available'} onClick={() => onOpen(r)}>
                Open to sign
              </button>
              <button disabled={!r.app_draft} title={r.app_draft ? 'Start a new proposal from this one. This one stays as it is.' : 'Saved before copying was available'} onClick={() => onDuplicate(r)}>Duplicate</button>
              <button onClick={() => openBox(r, 'resend')}>{r.sign_emailed_at ? 'Re-send' : 'Email to sign'}</button>
              <button onClick={() => openBox(r, 'signed')}>Signed outside the app</button>
              <button onClick={() => openBox(r, 'follow')}>Follow-up date</button>
              <button onClick={() => { setLosing(losing === r.id ? null : r.id); setReason(''); setVoiding(null); setBox(null); }}>Mark lost</button>
              <button className="void-btn" onClick={() => { setVoiding(voiding === r.id ? null : r.id); setVoidWhy(''); setLosing(null); setBox(null); }}>Void</button>
            </div>
            {box?.id === r.id && box.kind === 'resend' && (
              <div className="lost-box">
                <div className="small">Emails {r.customer} the proposal PDF and a new "Review and sign" link. Any older link stops working.</div>
                <input type="email" placeholder="Customer email" value={email} onChange={e => setEmail(e.target.value)} />
                <button className="primary" disabled={busy || !email.trim()} onClick={() => doResend(r)}>{busy ? 'Sending…' : `Send #${r.number}`}</button>
              </div>
            )}
            {box?.id === r.id && box.kind === 'signed' && (
              <div className="lost-box stack signed-out">
                <div className="small">For a copy signed on paper or in another tool (Authentisign, DocuSign). It marks #{r.number} signed, adds the PDF to FieldRoutes, emails {r.rep || 'the rep'}, Lindsey and John, and turns off the customer's signing link. The customer is not emailed.</div>
                <label className="small">Signed PDF<input type="file" accept="application/pdf,.pdf" onChange={e => setSigFile(e.target.files?.[0] ?? null)} /></label>
                <label className="small">Who signed<input placeholder="Name or names on the signature" value={signer} maxLength={80} onChange={e => setSigner(e.target.value)} /></label>
                <label className="small">Date signed<input type="date" max={today} value={sigDate} onChange={e => setSigDate(e.target.value)} /></label>
                <label className="small">How they will pay
                  <select value={sigPay} onChange={e => setSigPay(e.target.value as PaymentMethod)}>
                    <option value="">Not sure yet</option>
                    {Object.entries(METHOD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </label>
                <button className="primary" disabled={busy || !sigFile || signer.trim().length < 3 || !sigDate} onClick={() => doSigned(r)}>{busy ? 'Saving…' : `Mark #${r.number} signed`}</button>
              </div>
            )}
            {box?.id === r.id && box.kind === 'follow' && (
              <div className="lost-box stack">
                <div className="small">When should we reach back out?</div>
                <div className="chips">
                  {([['1 week', 7], ['2 weeks', 14], ['30 days', 30], ['60 days', 60], ['90 days', 90]] as const).map(([l, n]) => {
                    const d = addDays(today, n);
                    return <button key={l} className={fuDate === d ? 'chip on' : 'chip'} onClick={() => setFuDate(d)}>{l}</button>;
                  })}
                </div>
                <input type="date" min={today} value={fuDate} onChange={e => setFuDate(e.target.value)} />
                <input placeholder="Why? (on vacation, waiting on a second quote…)" value={fuNote} onChange={e => setFuNote(e.target.value)} />
                <div className="chips">
                  <button className="primary" disabled={busy || !fuDate} onClick={() => saveFollow(r, fuDate)}>Save follow-up</button>
                  {r.follow_up_on && <button disabled={busy} onClick={() => saveFollow(r, null)}>Clear it</button>}
                </div>
              </div>
            )}
            {box?.id === r.id && box.kind === 'views' && (
              <div className="lost-box stack">
                {!views && <div className="small muted">Loading…</div>}
                {views && views.length === 0 && <div className="small muted">Opened before we started timing views (Dec 18).</div>}
                {views?.map(v => (
                  <div key={v.opened_at} className="small row-between">
                    <span>{viewWhen(v.opened_at)}</span>
                    <span className="muted">{v.seconds > 0 ? duration(v.seconds) : 'a few seconds'}</span>
                  </div>
                ))}
                <div className="small muted">Time counts only while the page is on their screen. Reading the attached PDF isn't counted.</div>
              </div>
            )}
            {voiding === r.id && (
              <div className="lost-box">
                <div className="small">Void #{r.number}? It comes off this list and out of the numbers, and the customer's signing link stops working. It is kept for history.</div>
                <div className="chips">
                  {VOID_REASONS.map(v => <button key={v} className={voidWhy === v ? 'chip on' : 'chip'} onClick={() => setVoidWhy(v)}>{v}</button>)}
                </div>
                <input placeholder="Or type why (optional)" value={VOID_REASONS.includes(voidWhy) ? '' : voidWhy} onChange={e => setVoidWhy(e.target.value)} />
                <button className="primary danger" onClick={() => doVoid(r.id)}>Void #{r.number}</button>
              </div>
            )}
            {losing === r.id && (
              <div className="lost-box">
                <div className="chips">{LOST_REASONS.map(x => <button key={x} aria-pressed={reason === x} onClick={() => setReason(x)}>{x}</button>)}</div>
                <input placeholder="Or say why" aria-label="Why it was lost" value={reason} onChange={e => setReason(e.target.value)} />
                <button className="primary" disabled={!reason.trim()} onClick={() => lose(r.id)}>Confirm lost</button>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
