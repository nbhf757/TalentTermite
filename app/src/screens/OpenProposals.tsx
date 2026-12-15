import { useEffect, useState } from 'react';
import { ageDays, loadOpenProposals, viewText, markLost, STALE_DAYS, summarize, VOID_REASONS, voidProposal, type OpenRow } from '../lib/openProposals';
import { money as $ } from '../lib/proposalDoc';
import { deleteProposalDraft, loadProposalDrafts, type DraftRow } from '../lib/proposalDrafts';

/** Saved, unsigned proposals, oldest first. Reopen one to get it signed, or mark it lost. */
export default function OpenProposals({ onOpen, onOpenDraft, onClose }: { onOpen: (r: OpenRow) => void; onOpenDraft: (r: DraftRow) => void; onClose?: () => void }) {
  const [rows, setRows] = useState<OpenRow[] | null>(null);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [err, setErr] = useState('');
  const [losing, setLosing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [voiding, setVoiding] = useState<string | null>(null);
  const [voidWhy, setVoidWhy] = useState('');

  const load = () => {
    setErr(''); loadOpenProposals().then(setRows).catch(e => setErr((e as Error).message));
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
      {!rows && !err && <p className="muted">Loading…</p>}
      {s && (
        <p className="small">
          {s.count} open, {$(s.value)} total.{' '}
          {s.stale > 0 ? <strong className="warn-text">{s.stale} open more than {STALE_DAYS} days.</strong> : `None open more than ${STALE_DAYS} days.`}
        </p>
      )}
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
            {viewText(r) && <div className="small muted">{viewText(r)}</div>}
            <div className="chips">
              <button disabled={!r.app_draft} title={r.app_draft ? '' : 'Saved before reopening was available'} onClick={() => onOpen(r)}>
                Open to sign
              </button>
              <button onClick={() => { setLosing(losing === r.id ? null : r.id); setReason(''); setVoiding(null); }}>Mark lost</button>
              <button className="void-btn" onClick={() => { setVoiding(voiding === r.id ? null : r.id); setVoidWhy(''); setLosing(null); }}>Void</button>
            </div>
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
                <input placeholder="Why? (price, went with someone else, no answer…)" value={reason} onChange={e => setReason(e.target.value)} />
                <button className="primary" onClick={() => lose(r.id)}>Confirm lost</button>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
