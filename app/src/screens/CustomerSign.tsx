// Customer-facing page from the "Review and sign" email link (/?sign=<token>). No login: the token is the key.
// Shows the saved proposal exactly as the PDF says it, lets the customer pick how to pay, type their name and sign.
import PortalSteps from '../components/PortalSteps';
import PlanPreview from '../components/PlanPreview';
import Crawl3DCard from '../components/Crawl3D';
import { useEffect, useRef, useState } from 'react';
import ContractSign from '../components/ContractSign';
import SignaturePad from '../components/SignaturePad';
import { METHOD_LABEL, chosenBlocks, financedBlocks, type DocBlock, type PaymentMethod, type ProposalDoc } from '../lib/proposalDoc';
import { supabase } from '../lib/supabase';
import { onFirstTouch, pingView, startViewTimer } from '../lib/viewTimer';

type View =
  | { state: 'loading' }
  | { state: 'error'; message: string; reload?: boolean }
  | { state: 'open'; number: number; doc: ProposalDoc; updated_at: string; customer_name: string; rep_name: string; payment_method: PaymentMethod; portal_url: string | null }
  | { state: 'signed'; number: number; brand?: string; phone?: string; emailed?: boolean; card?: boolean; portal_url?: string | null };

async function call(body: Record<string, unknown>) {
  if (!supabase) throw new Error('This page is not connected. Please call us.');
  const { data, error } = await supabase.functions.invoke('submit-proposal', { body });
  if (error) {
    let msg = 'Something went wrong. Please try again, or call us.', reload = false;
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) { msg = b.error; reload = !!b.reload; } } catch { /* keep */ }
    const e = new Error(msg) as Error & { reload?: boolean }; e.reload = reload; throw e;
  }
  return data;
}

const METHODS = Object.entries(METHOD_LABEL) as [Exclude<PaymentMethod, ''>, string][];

type Pick = { declined: string[]; toggle: (k: string) => void } | null;

function Block({ b, pick }: { b: DocBlock; pick?: Pick }) {
  switch (b.kind) {
    case 'h': return <h3>{b.text}</h3>;
    case 'sub': {
      if (!pick || !b.pkg) return <h4 style={{ margin: '10px 0 4px' }}>{b.text}</h4>;
      const out = pick.declined.includes(b.pkg);
      return <label className="check" style={{ margin: '10px 0 4px', gap: 8, opacity: out ? 0.55 : 1 }}>
        <input type="checkbox" style={{ width: 22, height: 22 }} checked={!out} onChange={() => pick.toggle(b.pkg!)} />
        <strong style={{ fontSize: 16, color: 'var(--ink)' }}>{b.text}</strong>{out && <span className="small muted">&nbsp;(not included)</span>}
      </label>;
    }
    case 'p': return <p>{b.text}</p>;
    case 'small': return <p className="small muted">{b.text}</p>;
    case 'alert': return <p className="warn-text" style={{ fontWeight: 700 }}>{b.text}</p>;
    case 'li': return <li>{b.text}</li>;
    case 'row': return <div className="row-between" style={{ fontWeight: b.bold ? 700 : 400 }}><span>{b.text}</span><span>{b.right}</span></div>;
    case 'plan': return <>{b.text && <p className="small muted">{b.text}</p>}<PlanPreview map={b.map} /></>;
    case 'photo': return null; // private photos: they are in the attached PDF
    case 'seen': return <><ul>{b.photos.filter(p => p.caption).map(p => <li key={p.path}>{p.caption}</li>)}</ul><p className="small muted">The photos are in the attached PDF.</p></>;
    case 'qr': return <figure className="qr"><img src={`data:image/png;base64,${b.png}`} alt={b.text} width={130} height={130} /><figcaption className="small">{b.text}</figcaption></figure>;
  }
}

/** Groups the blocks into cards at each heading, and runs of QR codes into one row. */
function DocView({ doc, pick, financed }: { doc: ProposalDoc; pick?: Pick; financed?: boolean }) {
  const groups: DocBlock[][] = [];
  const chosen = chosenBlocks(doc, pick?.declined ?? []);
  for (const b of financed ? financedBlocks(chosen) : chosen) { if (b.kind === 'h' || !groups.length) groups.push([]); groups[groups.length - 1].push(b); }
  return <>{groups.map((g, gi) => {
    const out: React.ReactNode[] = [];
    for (let i = 0; i < g.length; i++) {
      if (g[i].kind === 'qr') { const run: DocBlock[] = []; while (g[i]?.kind === 'qr') run.push(g[i++]); i--; out.push(<div key={i} className="qr-row">{run.map((b, k) => <Block key={k} b={b} />)}</div>); }
      else if (g[i].kind === 'li') { const run: DocBlock[] = []; while (g[i]?.kind === 'li') run.push(g[i++]); i--; out.push(<ul key={i}>{run.map((b, k) => <Block key={k} b={b} />)}</ul>); }
      else out.push(<Block key={i} b={g[i]} pick={pick} />);
    }
    return <section key={gi} className="card">{out}</section>;
  })}</>;
}

export default function CustomerSign({ token }: { token: string }) {
  const [view, setView] = useState<View>({ state: 'loading' });
  const [method, setMethod] = useState<PaymentMethod>('');
  const [name, setName] = useState('');
  const [sig, setSig] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [ack, setAck] = useState({ statement: false, cancel: false }); // proposals with the Virginia contract terms (Nathan 2026-12-29)
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [declined, setDeclined] = useState<string[]>([]);
  const [viewId, setViewId] = useState<string | null>(null);
  const openedAt = useRef<number | undefined>(undefined);

  const load = () => {
    setView({ state: 'loading' }); setMsg('');
    setViewId(null);
    call({ action: 'view', quiet: true, token }).then(d => {
      if (d.signed) setView({ state: 'signed', number: d.number, brand: d.brand, phone: d.phone });
      else { setView({ state: 'open', ...d }); setMethod(m => m || d.payment_method || ''); setName(n => n || d.customer_name || ''); }
    }).catch((e: Error & { reload?: boolean }) => setView({ state: 'error', message: e.message }));
  };
  useEffect(load, [token]);
  // Time on screen for this open, shown to the rep on Open proposals.
  // It counts from the first tap, scroll or key press, because email security scanners load this page by themselves.
  const isOpen = view.state === 'open';
  useEffect(() => {
    if (!isOpen) return;
    const shown = Date.now();
    return onFirstTouch(() => {
      call({ action: 'opened', token }).then(d => { openedAt.current = shown; setViewId(d.view_id ?? null); }).catch(() => { /* best effort */ });
    });
  }, [isOpen, token]);
  useEffect(() => {
    if (!viewId) return;
    return startViewTimer((secs, final) => pingView(token, viewId, secs, final), document, window, openedAt.current);
  }, [token, viewId]);

  const sign = async () => {
    if (view.state !== 'open') return;
    setBusy(true); setMsg('');
    try {
      const d = await call({ action: 'sign', token, updated_at: view.updated_at, name, signature: sig, method, agree, declined, ack: ack.statement && ack.cancel, no_down: noDown });
      setView({ state: 'signed', ...d });
      window.scrollTo(0, 0);
    } catch (e) {
      const err = e as Error & { reload?: boolean };
      if (err.reload) setView({ state: 'error', message: err.message, reload: true }); else setMsg(err.message);
    }
    setBusy(false);
  };

  // Financing the whole job needs no down payment. One the rep already set up with financing stays as written.
  const noDown = view.state === 'open' && method.startsWith('finance') && !view.payment_method.startsWith('finance');
  const brand = view.state === 'open' ? view.doc.brand : view.state === 'signed' ? view.brand : undefined;
  return (
    <div className="app">
      <header className="topbar"><span className="brand">{brand ?? 'Talent'}</span><span className="sub">Your proposal</span></header>
      <div className="screen">
        {view.state === 'loading' && <p className="muted">Loading your proposal…</p>}
        {view.state === 'error' && <section className="card"><p className="warn">{view.message}</p>{view.reload && <button className="primary" onClick={load}>Reload</button>}</section>}
        {view.state === 'signed' && (
          <section className="card">
            <h3>Thank you! Proposal #{view.number} is signed.</h3>
            <p>{view.emailed === false ? 'Our office has your signed copy and will send it to you.' : view.emailed ? 'A signed copy is on its way to your email.' : ''} Our office will contact you to schedule.</p>
            {view.card && (<>
              <p><strong>Next step: add your card.</strong> It goes into your secure customer portal. We never see or store your card number.</p>
              {view.portal_url && <PortalSteps portal={view.portal_url} />}
              {view.portal_url && <a className="button primary" href={view.portal_url} target="_blank" rel="noopener noreferrer">Open customer portal</a>}
            </>)}
            {view.phone && <p className="small muted">Questions? Call us at {view.phone}.</p>}
          </section>
        )}
        {view.state === 'open' && (<>
          <section className="card">
            {view.doc.logo && <img className="prop-logo" src={`data:image/png;base64,${view.doc.logo}`} alt={view.doc.brand} />}
            <h3>Proposal #{view.number}</h3>
            <p className="small muted">{view.doc.customerLines.join(' · ')}<br />Prepared by {view.rep_name} · {view.doc.date}</p>
          </section>
          {view.doc.choice && <p className="small muted">Want to start with part of the plan? Uncheck a package to leave it out for now. The total updates.</p>}
          {view.doc.crawl3d && (
            <section className="card">
              <h3>Your Crawl Space in 3D</h3>
              <Crawl3DCard scene={view.doc.crawl3d} off={declined} logo={view.doc.logo} photos={(view.doc.crawl3d.photos ?? []).map(p => ({ spot: p.spot, note: p.note, url: p.src }))} />
            </section>
          )}
          <DocView doc={view.doc} financed={noDown} pick={view.doc.choice ? { declined, toggle: k => setDeclined(d => d.includes(k) ? d.filter(x => x !== k) : [...d, k]) } : null} />
          <section className="card">
            <h3>How would you like to pay?</h3>
            <div className="chips">
              {METHODS.map(([m, label]) => <button key={m} className={method === m ? 'opt active' : 'opt'} onClick={() => setMethod(m)}>{label}</button>)}
            </div>
            {method === 'card' && <p className="small muted">After you sign, you will add your card in your customer portal (FieldRoutes' secure site). We never see or store your card number.</p>}
            {method.startsWith('finance') && <p className="small muted">Use the QR code above to apply. Approval is needed before we schedule.{noDown && ' With the whole job financed, no down payment is due.'}</p>}
          </section>
          <section className="card">
            <h3>Accept and sign</h3>
            <label className="block">Your full name<input value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></label>
            {view.doc.contract && <ContractSign {...ack} onChange={p => setAck(a => ({ ...a, ...p }))} />}
            <SignaturePad label="Sign here with your finger or mouse" value={sig} onChange={setSig} />
            <label className="check small" style={{ gap: 8, margin: '10px 0' }}>
              <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
              I have read this proposal and its terms, I accept it, and I agree that my electronic signature is the same as signing on paper.
            </label>
            {msg && <p className="warn small">{msg}</p>}
            {view.doc.choice && declined.length >= view.doc.choice.packages.length && <p className="warn small">Keep at least one package to sign.</p>}
            <button className="primary wide" disabled={busy || (!!view.doc.contract && !(ack.statement && ack.cancel)) || !method || !sig || !agree || name.trim().length < 3 || (!!view.doc.choice && declined.length >= view.doc.choice.packages.length)} onClick={sign}>{busy ? 'Saving…' : 'Accept and sign'}</button>
            {!method && <p className="small muted">Choose how you would like to pay first.</p>}
          </section>
          <p className="muted small center">Questions? Call us at {view.doc.company.phone} | {view.doc.company.email}</p>
        </>)}
      </div>
    </div>
  );
}
