import { useEffect, useMemo } from 'react';
import { measuredText, type Section, type Totals } from '../lib/footprint';
import Crawl3DCard, { preload3d } from '../components/Crawl3D';
import { DEFAULT_HEIGHT_IN, HEIGHT_MAX_IN, HEIGHT_MIN_IN, offer3d, proposalScene, type View3d } from '../lib/crawl3d';
import { sectionIsExtra } from './DrawingScreen';
import PlanPreview from '../components/PlanPreview';
import type { CrewMap } from '../lib/crewMarks';
import type { PriceBook } from '../lib/priceBook';
import type { Suggestion } from '../lib/suggestions';
import { COMPANY, FINANCING, INTRO, WARRANTY, notices } from '../lib/terms';
import ContractSign from '../components/ContractSign';
import { cleanTimeline, scheduleTerm } from '../lib/contract';
import SignaturePad from '../components/SignaturePad';
import PortalSteps from '../components/PortalSteps';
import { INTERVAL, METHOD_LABEL, ONGOING_LABEL, money as $, declinedText, packagePriceText, proposalView, recurringNote, totalLabel, type PaymentMethod } from '../lib/proposalDoc';
import { discountLabel } from '../lib/pricing';
import { defaultPackaging, type Package, type PkgKey } from '../lib/packages';
import { BRANDS, customerReady, type Brand, type Customer } from './CustomerScreen';
import type { Work } from './WorkScreen';
import { ALL_POINTS, commentsMissing, type Answers } from '../lib/inspection';
import { conflicts, openConflicts, type CheckState, type PhotoCheck } from '../lib/photoInspection';
import { PhotoConflicts } from '../components/PhotoCheck';
import { encapsulationIncludes, isEncapsulation } from '../lib/variants';
import { FINANCING_QR } from '../lib/financingQr';
import { LOGOS } from '../lib/logos';
import { usePortalUrl } from '../lib/portal';
import { itemOptions, type Photo } from '../lib/pastWork';
import { ItemPhotoPick, PastWorkPick } from '../components/PastWork';
import { HEADING, useRepPhotoUrl, useRepPhotoUrls, type RepPhoto } from '../lib/repPhotos';

export type { PaymentMethod };
export type SaveState =
  | { status: 'waiting'; note?: string }                        // signed, not on the server yet
  | { status: 'sending' }
  | { status: 'saved'; number: number; emailed: boolean; emailNote?: string; frNote?: string; frTasks?: number; frDoc?: boolean };
export type Signoff = {
  method: PaymentMethod; customerSig: string | null; repSig: string | null; signedAt: string | null;
  customerPrintName?: string; // who actually signed, printed under the signature (Nathan 2026-12-10 feedback)
  ackStatement?: boolean; ackCancel?: boolean; // Virginia contract acknowledgments (Nathan 2026-12-29)
  clientRef?: string; save?: SaveState;
  unsigned?: { status: 'sending'; email?: boolean } | { status: 'saved'; number: number; at: string; frNote?: string; frDoc?: boolean; emailedTo?: string; emailNote?: string } | { status: 'error'; note: string };
};
export const emptySignoff = (): Signoff => ({ method: '', customerSig: null, repSig: null, signedAt: null });

const METHODS = Object.entries(METHOD_LABEL) as [Exclude<PaymentMethod, ''>, string][];

export default function ProposalScreen({ brand, customer, book, totals, work, suggestions, answers, comments, signoff, onSignoff, onRetry, onSaveUnsigned, onWork, plan, drawingIssues = [], photos = [], sections = [], photoCheck, photoState, onReadPhotos, onInspection }: {
  brand: Brand; customer: Customer; book: PriceBook; totals: Totals; work: Work; suggestions: Suggestion[]; answers: Answers;
  comments: string; signoff: Signoff; onSignoff: (s: Signoff) => void; onRetry: () => void; onSaveUnsigned: (emailToSign?: boolean) => void;
  onWork: (w: Work) => void; plan?: CrewMap | null; drawingIssues?: string[]; photos?: Photo[]; sections?: Section[];
  photoCheck?: PhotoCheck; photoState?: CheckState; onReadPhotos?: () => void; onInspection?: () => void; // what this home's photos show (Nathan 2026-12-24)
}) {
  const { packaging, allPackages, declined, quote: q, fullTotal, down, problems, ongoing, hasAprilaire, terms, recurringOff, closing } = proposalView({ book, totals, work, method: signoff.method });
  // Customer can leave whole packages out (Nathan 2026-12-03), never single lines.
  const canChoose = allPackages.length > 1;
  const isOut = (k: PkgKey) => declined.some(p => p.key === k);
  const toggle = (k: PkgKey) => {
    const pk = work.packaging ?? defaultPackaging();
    const cur = pk.declined ?? [];
    onWork({ ...work, packaging: { ...pk, declined: cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k] } });
  };
  const portal = usePortalUrl();
  // Past-work photos the rep picked for each item on the Work tab (Nathan 2026-12-11: the Proposal tab stays clean); shown here as on the PDF.
  const pwPicks = work.pastWorkPicks ?? {};
  const blockers = [...drawingIssues, ...problems];
  if (!customerReady(customer)) blockers.unshift('Finish the customer details.');
  if (commentsMissing(answers)) blockers.push('Add a note under each inspection finding marked in orange.');
  const toCheck = openConflicts(photoCheck, conflicts(photoCheck, answers, k => ALL_POINTS.find(p => p.key === k)?.label ?? k));
  if (toCheck.length) blockers.push(`Check the ${toCheck.length === 1 ? 'item' : `${toCheck.length} items`} at the top of this page.`);
  if (!signoff.method) blockers.push('Choose a payment method.');
  const set = (p: Partial<Signoff>) => onSignoff({ ...signoff, ...p });
  const canSign = blockers.length === 0;
  // Emailing to sign later: everything but the payment choice, which the customer makes online.
  const emailBlock = !customer.email ? 'Add the customer\'s email to send it to them.' : blockers.find(b => b !== 'Choose a payment method.');
  const signed = !!signoff.signedAt;
  const printName = signoff.customerPrintName ?? `${customer.first_name} ${customer.last_name}`.trim();

  return (
    <div className="screen proposal">
      {!signed && !photoCheck && photoState?.status === 'error' && <p className="small muted">Photos not checked: {photoState.note} <button className="link" onClick={onReadPhotos}>Try again</button></p>}
      {!signed && photoState?.status === 'reading' && <p className="small muted" role="status">Checking this home's photos against the inspection. This can take a minute or two.</p>}
      {!signed && photoCheck && <PhotoConflicts list={toCheck} onFix={() => onInspection?.()}
        onOk={id => onWork({ ...work, photoCheck: { ...photoCheck, ok: [...(photoCheck.ok ?? []), id] } })} />}
      <header className="prop-head card">
        <div>
          <img className="prop-logo" src={`data:image/png;base64,${LOGOS[brand]}`} alt={BRANDS[brand]} />
          <div className="muted small">{COMPANY.address} | {COMPANY.license}</div>
        </div>
        <div className="prop-meta small">
          <div>Prepared for <strong>{customer.first_name} {customer.last_name}</strong></div>
          <div>{customer.address}{customer.city ? `, ${customer.city}` : ''} {customer.state} {customer.zip}</div>
          <div>{new Date().toLocaleDateString()}</div>
        </div>
      </header>

      <section className="card prop-sec">
        <p>{INTRO}</p>
        {suggestions.length > 0 && (<>
          <h3>Inspection Findings</h3>
          <ul>{suggestions.map(s => <li key={s.point}>{s.reason}</li>)}</ul>
        </>)}
        {comments.trim() && (<>
          <h3>Inspector's Notes</h3>
          <p style={{ whiteSpace: 'pre-wrap' }}>{comments.trim()}</p>
        </>)}
        {(work.repPhotos ?? []).length > 0 && (<>
          <h3>{HEADING.proposal}</h3>
          <div className="seen-grid">{(work.repPhotos ?? []).map(p => <SeenPhoto key={p.id} p={p} />)}</div>
        </>)}
        {totals.perimeterLf > 0 && <p className="muted small">{measuredText(totals)}</p>}
      </section>

      <section className="card prop-sec">
        <h3>Recommended Solutions</h3>
        {canChoose && !signed && <p className="small muted">Want to start with part of the plan? Uncheck a package to leave it out for now.</p>}
        {allPackages.map(p => (
          <div key={p.key} className={isOut(p.key) ? 'pkg pkg-out' : 'pkg'}>
            <div className="pkg-head">
              {canChoose && <label className="check pkg-pick"><input type="checkbox" disabled={signed} checked={!isOut(p.key)} onChange={() => toggle(p.key)} aria-label={`Include ${p.name}`} /></label>}
              <span className="pkg-title">{p.name}{isOut(p.key) && <span className="muted small"> (not included)</span>}</span>
              {packaging.showPackagePrices && <span className="pkg-price">{packagePriceText(p)}</span>}
            </div>
            <div className="muted small">{p.pitch}</div>
            <ul className="pkg-scope">
              {p.lines.map((l, i) => (
                <li key={l.key}>{p.scope[i]}
                  {l.item.recurring_price != null && <span className="muted"> ({recurringNote(l.item, recurringOff)})</span>}
                  {isEncapsulation(l.item.name) && <div className="muted small">{encapsulationIncludes(work.ventCount)}</div>}
                  {(() => { const o = photos.length ? itemOptions(photos, l.item.name) : null;
                    return o && <ItemPhotoPick options={o.photos} picked={pwPicks[l.key] ?? []} editable={false} onChange={() => undefined} />; })()}
                </li>
              ))}
            </ul>
            {p.warranties.length > 0 && <div className="pkg-warranty small">Includes: {p.warranties.join(' | ')}</div>}
          </div>
        ))}
        <div className="summary">
          {q.discountAmount > 0 && <div className="sum-row"><span>Plan value</span><span>{$(q.subtotal)}</span></div>}
          {q.discountAmount > 0 && <div className="sum-row"><span>{discountLabel(q.discountPct, !!work.military)}</span><span>−{$(q.discountAmount)}</span></div>}
          <div className="sum-row total"><span>{totalLabel(ongoing)}</span><span>{$(q.total)}</span></div>
          {Object.entries(ongoing).map(([k, v]) => <div key={k} className="sum-row muted"><span>{ONGOING_LABEL}</span><span>{$(v)} {INTERVAL[k]}</span></div>)}
          {q.total > 0 && <div className="sum-row"><span>Down payment{down.amount > 0 ? ` (${down.pct}%)` : ''}</span><span>{$(down.amount)}</span></div>}
          {q.total > 0 && <div className="sum-row"><span>{closing ? 'Due at closing' : 'Balance at completion'}</span><span>{$(down.balance)}</span></div>}
          {!signed && q.requiredDownPct > 0 && down.amount < q.requiredDown && (
            // The down payment can be set here too (Nathan 2026-12-15: he couldn't find it and couldn't go on).
            <div className="row small" style={{ marginTop: 6 }}>
              <span className="warn">Jobs over $4,000 need {q.requiredDownPct}% down ({$(q.requiredDown)}), unless the whole job is financed.</span>
              <button onClick={() => onWork({ ...work, down: { pct: q.requiredDownPct } })}>Use {q.requiredDownPct}% down</button>
            </div>
          )}
          {!signed && !closing && signoff.method.startsWith('finance') && down.amount > 0 && (
            // The 25% set before financing was picked (app checkup, Nathan 2026-12-31). The rep decides: some jobs are part down, part financed.
            <div className="row small" style={{ marginTop: 6 }}>
              <span className="warn">Financing the whole job? Then no down payment is needed.</span>
              <button onClick={() => onWork({ ...work, down: {} })}>Use $0 down</button>
            </div>
          )}
          {declined.length > 0 && <p className="small muted">{declinedText(declined.map(p => p.name))}</p>}
        </div>
      </section>

      {plan && (
        <section className="card prop-sec">
          <h3>Your Foundation Drawing</h3>
          {plan.marks.length > 0 && <p className="small muted">Numbers show what we found and where.</p>}
          <PlanPreview map={plan} />
        </section>
      )}

      {allPackages.length > 0 && offer3d(sections, fullTotal) && (
        <Crawl3DSection sections={sections} packages={allPackages} total={fullTotal} off={declined.map(p => p.key)} answers={answers} work={work} logo={LOGOS[brand]} locked={signed}
          onView={view3d => onWork({ ...work, view3d })} />
      )}

      <section className="card prop-sec">
        <h3>Warranty and Protection</h3>
        <ul>
          <li>{WARRANTY.workmanship}</li>
          {hasAprilaire && <li>{WARRANTY.aprilaire}</li>}
          <li>Licensed and insured. {COMPANY.license}.</li>
        </ul>
        {notices(closing).map(n => <p key={n} className="notice">{n}</p>)}
      </section>

      <section className="card prop-sec">
        <h3>Payment</h3>
        <div className="chips">
          {METHODS.map(([m, label]) => (
            <button key={m} disabled={signed} className={signoff.method === m ? 'opt active' : 'opt'} onClick={() => set({ method: m })}>{label}</button>
          ))}
        </div>
        {signoff.method.startsWith('finance') && <p className="small">{FINANCING.note}</p>}
        <div className="financing">
          <p className="small"><strong>Financing available through Regions Bank.</strong> {FINANCING.apply}</p>
          <div className="qr-row">
            {FINANCING_QR.map(qr => (
              <figure key={qr.code} className="qr">
                <img src={`data:image/png;base64,${qr.png}`} alt={`QR code to prequalify, ${qr.label}`} width={140} height={140} />
                <figcaption className="small">{qr.label}</figcaption>
              </figure>
            ))}
          </div>
          <p className="muted small">*Subject to credit approval.</p>
        </div>
        {signoff.method === 'card' && <p className="small muted">After signing, the card goes into your Talent customer portal (FieldRoutes' secure site). Talent never sees or stores the card number.</p>}
      </section>

      <section className="card prop-sec">
        <h3>Terms and Conditions</h3>
        {[scheduleTerm(signoff.signedAt ? new Date(signoff.signedAt) : new Date(), cleanTimeline(work.timeline), signed), ...terms].map(t => <p key={t.title} className="small"><strong>{t.title}.</strong> {t.text}</p>)}
      </section>

      {!signoff.signedAt && <PastWorkPick photos={photos} />}

      <section className="card prop-sec">
        <h3>Acceptance</h3>
        {!canSign && <ul className="warn small">{blockers.map(b => <li key={b}>{b}</li>)}</ul>}
        {canSign && !signed && (<>
          <label className="field" style={{ display: "block", marginBottom: 8 }}>Customer's printed name
            <input value={printName} onChange={e => set({ customerPrintName: e.target.value })} autoComplete="off" placeholder="Name of the person signing" />
          </label>
          <p className="small muted">Rep: tell the customer out loud that they have three business days to cancel. No email on file? Leave them a printed copy.</p>
          <ContractSign statement={!!signoff.ackStatement} cancel={!!signoff.ackCancel} onChange={p => set({ ...(p.statement != null ? { ackStatement: p.statement } : {}), ...(p.cancel != null ? { ackCancel: p.cancel } : {}) })} />
          <SignaturePad label={`Customer: ${printName || 'sign here'}`} value={signoff.customerSig} onChange={v => set({ customerSig: v })} />
          <SignaturePad label="Talent representative" value={signoff.repSig} onChange={v => set({ repSig: v })} />
          <button className="primary wide" disabled={!signoff.ackStatement || !signoff.ackCancel || !signoff.customerSig || !signoff.repSig || printName.trim().length < 2} onClick={() => set({ customerPrintName: printName.trim(), signedAt: new Date().toISOString(), clientRef: signoff.clientRef ?? crypto.randomUUID(), save: { status: 'waiting' } })}>
            Accept and sign
          </button>
        </>)}
        {!signed && <UnsignedSave state={signoff.unsigned} disabled={problems.length > 0 || drawingIssues.length > 0 || !customerReady(customer)} onSave={onSaveUnsigned} emailBlock={emailBlock} email={customer.email} />}
        {signed && (<>
          <p><strong>Signed {new Date(signoff.signedAt!).toLocaleString()}.</strong> A copy will be emailed to you, and our office will contact you to schedule.</p>
          <SaveStatus save={signoff.save} email={customer.email} onRetry={onRetry} />
          {signoff.method === 'card' && (
            <div className="financing">
              <p className="small"><strong>Next: add your card in the customer portal.</strong> {customer.email ? 'The link is also in your emailed copy.' : 'Our office can also take it by phone.'}</p>
              {portal && <PortalSteps portal={portal} />}
              {portal
                ? <a className="button primary" href={portal} target="_blank" rel="noopener noreferrer">Open customer portal</a>
                : <p className="small muted">Rep: the portal link isn't set up in the app yet. Help the customer sign in to the portal, or the office will call for the card.</p>}
            </div>
          )}
        </>)}
      </section>
      <p className="muted small center">Questions? Call us at {COMPANY.phone} | {COMPANY.email}</p>
    </div>
  );
}

/** Rep-facing: whether the signed proposal reached the office. */
function SaveStatus({ save, email, onRetry }: { save?: SaveState; email: string; onRetry: () => void }) {
  if (!save) return null;
  if (save.status === 'sending') return <p className="small muted">Sending to the office…</p>;
  if (save.status === 'saved') return (
    <p className="small ok">
      Saved as proposal #{save.number}.{' '}
      {save.emailed ? `PDF emailed to ${email}.` : save.emailNote ?? 'PDF saved; no customer email was sent.'}
      {save.frDoc && ' PDF added to the customer in FieldRoutes.'}
      {!!save.frTasks && ` Scheduling task sent to the office (${save.frTasks}).`}
      {save.frNote && <span className="warn"> {save.frNote}</span>}
    </p>
  );
  return (
    <div className="small warn">
      Not sent to the office yet{save.note ? `: ${save.note}` : '.'} It is kept on this device and sends automatically.
      {' '}<button className="link" onClick={onRetry}>Try now</button>
    </div>
  );
}

/** Customer not ready to sign: save to the office as Sent, with a PDF marked Not signed. */
function UnsignedSave({ state, disabled, onSave, emailBlock, email }: { state: Signoff['unsigned']; disabled: boolean; onSave: (emailToSign?: boolean) => void; emailBlock?: string; email: string }) {
  const sending = state?.status === 'sending';
  return (
    <div className="unsigned-save">
      <p className="small muted">Customer wants to think it over?</p>
      <button className="wide" disabled={!!emailBlock || sending}
        onClick={() => { if (window.confirm(`Email this proposal to ${email} so they can review and sign it online?`)) onSave(true); }}>
        {sending && state.email ? 'Sending…' : 'Email to customer to sign later'}
      </button>
      {emailBlock && <p className="small muted">{emailBlock}</p>}
      <button className="wide" disabled={disabled || sending} onClick={() => onSave(false)}>
        {sending && !state.email ? 'Saving…' : state?.status === 'saved' ? 'Save changes (not signed yet)' : 'Save, not signed yet'}
      </button>
      {state?.status !== 'saved' && <p className="small muted">Save, not signed yet does not email the customer. It gives the proposal a number, lists it in Open, and adds a copy marked NOT SIGNED to the customer's FieldRoutes documents (hidden from their portal). Still working on it? Use Save draft at the bottom instead.</p>}
      {state?.status === 'saved' && <p className="small ok">Saved as proposal #{state.number} ({new Date(state.at).toLocaleTimeString()}).
        {state.emailedTo && ` Emailed to ${state.emailedTo} with a link to sign online.`}
        {state.frDoc && ' Copy added to the customer in FieldRoutes.'} The customer can still sign here later.
        {state.emailNote && <span className="warn"> {state.emailNote}</span>}
        {state.frNote && <span className="warn"> {state.frNote}</span>}</p>}
      {state?.status === 'error' && <p className="small warn">Not saved: {state.note}</p>}
    </div>
  );
}

/** One of the rep's photos as the customer sees it (Nathan 2026-12-15). */
function SeenPhoto({ p }: { p: RepPhoto }) {
  const url = useRepPhotoUrl(p);
  return <figure>{url ? <img src={url} alt={p.note} /> : <div className="seen-ph" />}{p.note.trim() && <figcaption>{p.note.trim()}</figcaption>}</figure>;
}

/** The crawl space in 3D (Nathan 2026-12-24): the rep turns it on for each proposal, then flips Today / The plan with the customer. */
function Crawl3DSection({ sections, packages, total, off, answers, work, logo, locked, onView }: {
  sections: Section[]; packages: Package[]; total: number; off: string[]; answers: Answers; work: Work; logo: string; locked: boolean; onView: (v: View3d) => void;
}) {
  const v = work.view3d ?? {}, photos = work.repPhotos ?? [], urls = useRepPhotoUrls(v.on ? photos : []);
  const scene = useMemo(() => proposalScene({ sections, isExtra: sectionIsExtra, packages, total, view: v, answers }), [sections, packages, total, answers, v.on, v.heightIn, v.run]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { preload3d(); }, []); // while there is signal, so it opens in a house with none
  if (locked && !scene) return null;
  return (
    <section className="card prop-sec">
      <h3>Your Crawl Space in 3D</h3>
      {!locked && <label className="check" style={{ gap: 8 }}><input type="checkbox" checked={!!v.on} onChange={e => onView({ ...v, on: e.target.checked })} />Include the 3D view on this proposal and the customer's link</label>}
      {scene && <Crawl3DCard scene={scene} off={off} logo={logo} photos={photos.filter(p => urls[p.id]).map(p => ({ spot: p.spot, note: p.note.trim(), url: urls[p.id] }))} />}
      {scene && !locked && (
        <details className="small">
          <summary>3D settings</summary>
          <div className="row" style={{ marginTop: 8 }}>
            <label>Crawl space height (inches)
              <input inputMode="numeric" style={{ width: 90 }} placeholder={String(DEFAULT_HEIGHT_IN)} defaultValue={v.heightIn ?? ''}
                onBlur={e => { const n = Math.round(Number(e.target.value)); onView({ ...v, heightIn: n > 0 ? Math.min(HEIGHT_MAX_IN, Math.max(HEIGHT_MIN_IN, n)) : null }); }} />
            </label>
            <label>Floor joists run
              <select value={v.run ?? ''} onChange={e => onView({ ...v, run: (e.target.value || null) as View3d['run'] })}>
                <option value="">Same as the marked joists</option><option value="x">Left to right on the drawing</option><option value="y">Up and down on the drawing</option>
              </select>
            </label>
          </div>
          <p className="muted">Everything else comes from the drawing. To change what shows, change the marks on the Drawing step or the items on Work. Tie photos to a spot under Photos for the customer on Work.</p>
        </details>
      )}
    </section>
  );
}
