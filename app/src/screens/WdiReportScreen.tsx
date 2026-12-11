import { useMemo } from 'react';
import SignaturePad from '../components/SignaturePad';
import { BUCKET_LABEL, REPORT_TEXT, WDI_KIND_LABEL, agentLabel, bucketLines, defaultBucket, listingFindings, priceShown, wdiProblems, type Bucket, type Listing, type Wdi } from '../lib/wdi';
import { pricedLines, type WdiInput } from '../lib/wdiSubmit';
import { money } from '../lib/proposalDoc';

/** Last WDI step: the pre-listing report (pre-listing only), who gets it, the inspector's signature, and Send. */
export default function WdiReportScreen({ input, onChange, onSend, onMakeProposal }: {
  input: WdiInput; onChange: (w: Wdi) => void; onSend: () => void; onMakeProposal: () => void;
}) {
  const { wdi: w, customer: c } = input;
  const up = (p: Partial<Wdi>) => onChange({ ...w, ...p });
  const upL = (p: Partial<Listing>) => up({ listing: { ...w.listing, ...p } });
  const pre = w.kind === 'prelisting';
  const findings = useMemo(() => listingFindings(w, input.answers), [w, input.answers]);
  const priced = useMemo(() => (pre ? pricedLines(input) : []), [pre, input]);
  const byBucket = bucketLines(priced, w.listing.moves);
  const problems = wdiProblems(w, c);
  const sent = w.send?.status === 'sent' ? w.send : null;
  const locked = !!sent || w.send?.status === 'sending';
  const rv = w.revise;

  // A plain function (not a component) so the textareas keep focus while typing.
  const section = ({ k, title, note, items, extra, extraLabel }: { k: Exclude<Bucket, 'none'>; title: string; note: string; items: string[]; extra?: keyof Listing; extraLabel?: string }) => (
    <section className="card">
      <h3>{title}</h3>
      <p className="small muted">{note}</p>
      {items.length ? <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="small muted">Nothing here yet.</p>}
      {byBucket[k].length > 0 && <>
        <p className="small"><strong>Our price to correct</strong></p>
        {byBucket[k].map(l => <div key={l.key} className="row-between small"><span>{l.item.name}{l.recurring ? ` (${l.recurring})` : ''}</span><span>{money(l.price)}</span></div>)}
      </>}
      {extra && <label className="block">{extraLabel}<textarea rows={2} value={w.listing[extra] as string} disabled={locked}
        onChange={e => upL({ [extra]: e.target.value } as Partial<Listing>)} placeholder="One per line" /></label>}
    </section>
  );

  return (
    <div className="screen">
      <h2>{rv ? `Correct WDI #${rv.number}` : pre ? 'Pre-listing report and send' : 'Review and send'}</h2>
      {rv && <section className="card">
        <p className="small">Correcting WDI #{rv.number}, inspected {rv.inspectedOn} by {rv.inspector}. The re-issued PDFs keep that inspector, date and signature, are marked "Revised", and go to FieldRoutes next to the originals.</p>
        <label className="block">What was corrected? (kept on the record)<textarea rows={2} value={rv.reason} disabled={locked}
          placeholder="For example: wrong address on the forms, or treatment done on 12/10" onChange={e => up({ revise: { ...rv, reason: e.target.value } })} /></label>
      </section>}
      <p className="small muted">{WDI_KIND_LABEL[w.kind || 'buyer']} for {c.address || 'the property'}. The NPMA-33{pre ? ', Moisture report and this report' : ' and Moisture report'} go to FieldRoutes, and an email with them waits in the office@ Outlook Drafts for the office to check and send.</p>

      {pre && <>
        {section({ k: 'must', title: REPORT_TEXT.must, note: REPORT_TEXT.mustNote, items: findings.must, extra: 'must', extraLabel: 'Anything else that must be fixed' })}
        {section({ k: 'borderline', title: REPORT_TEXT.borderline, note: "Moisture and conditions that may be required depending on the buyer's inspection. The report explains why these can change.", items: findings.borderline, extra: 'borderline', extraLabel: 'Other borderline items' })}
        <section className="card">
          <h3>{REPORT_TEXT.home}</h3>
          <p className="small muted">Rodents, HVAC, plumbing, odd construction or repairs. The report says we are not home inspectors, HVAC, electrical, or structural engineers.</p>
          {findings.home.length ? <ul>{findings.home.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="small muted">Nothing here yet.</p>}
          {byBucket.home.length > 0 && byBucket.home.map(l => <div key={l.key} className="row-between small"><span>{l.item.name}</span><span>{money(l.price)}</span></div>)}
          {([['hvac', 'Possible HVAC issues'], ['plumbing', 'Possible plumbing issues'], ['construction', 'Odd construction or repairs'], ['other', 'Anything else']] as const).map(([k, label]) =>
            <label key={k} className="block">{label}<textarea rows={2} value={w.listing[k]} disabled={locked} placeholder="One per line" onChange={e => upL({ [k]: e.target.value })} /></label>)}
        </section>
        {priced.length > 0 && <section className="card">
          <h3>Where each priced item goes</h3>
          <p className="small muted">From the Work step. Move an item to another section, or leave it off the report. Untick "Show price" for work you're not sure about: the report names it and says to call us for a price.</p>
          {priced.map(l => { const bk = w.listing.moves[l.key] ?? defaultBucket(l.item); return (
            <div key={l.key} className="row-between small" style={{ padding: '4px 0', gap: 8 }}>
              <span style={{ flex: 1 }}>{l.item.name} · {money(l.price)}</span>
              {bk !== 'none' && <label className="check"><input type="checkbox" disabled={locked} checked={priceShown(l.key, bk, w.listing.showPrice)}
                onChange={e => upL({ showPrice: { ...w.listing.showPrice, [l.key]: e.target.checked } })} />&nbsp;Show price</label>}
              <select disabled={locked} value={w.listing.moves[l.key] ?? defaultBucket(l.item)} onChange={e => upL({ moves: { ...w.listing.moves, [l.key]: e.target.value as Bucket } })}>
                {(Object.keys(BUCKET_LABEL) as Bucket[]).map(b => <option key={b} value={b}>{BUCKET_LABEL[b]}</option>)}
              </select>
            </div>
          ); })}
        </section>}
        {!priced.length && <p className="small warn-text">No prices yet. Add the work on the Work step to show prices on the report.</p>}
      </>}

      <section className="card">
        <h3>Email draft for the office</h3>
        <label className="check"><input type="checkbox" disabled={locked} checked={w.emailAgent} onChange={e => up({ emailAgent: e.target.checked })} />
          &nbsp;{agentLabel(w.kind)}: {w.agent.email || <span className="warn-text">no email entered (Customer step)</span>}</label>
        <label className="check"><input type="checkbox" disabled={locked} checked={w.emailCustomer} onChange={e => up({ emailCustomer: e.target.checked })} />
          &nbsp;Customer: {c.email || <span className="muted">no email entered</span>}</label>
        <p className="small muted">Nothing is emailed automatically. The office reviews the draft in Outlook and sends it. A copy always goes to the customer's FieldRoutes Documents when the customer is linked.</p>
      </section>

      <section className="card">
        <h3>Inspector</h3>
        {rv ? <p className="small muted">{rv.inspector}, license {rv.license}. Their saved signature is used.</p> : <>
        <label className="block">Your WDI license number<input value={w.license} disabled={locked} onChange={e => up({ license: e.target.value })} /></label>
        {!locked && <SignaturePad label={`Inspector: ${input.inspector}`} value={w.sig} onChange={sig => up({ sig })} />}
        {locked && w.sig && <p className="small muted">Signed.</p>}
        </>}
      </section>

      {problems.length > 0 && !sent && <section className="card"><ul className="warn-text small">{problems.map(p => <li key={p}>{p}</li>)}</ul></section>}

      <div className="save-bar">
        {w.send?.status === 'error' && <span className="small warn-text">{w.send.note}</span>}
        {sent
          ? <span className="small">{rv ? `Re-issued WDI #${sent.number}.` : `Saved as WDI #${sent.number}.`}{sent.emailedTo.length ? ` Email draft for ${sent.emailedTo.join(', ')} is in office@ Drafts.` : ''}{sent.frDocs ? ' Saved to FieldRoutes.' : ''}{sent.note ? ` ${sent.note}` : ''}</span>
          : <button className="primary" disabled={problems.length > 0 || w.send?.status === 'sending'} onClick={onSend}>{w.send?.status === 'sending' ? 'Saving…' : rv ? 'Re-issue corrected reports' : 'Finish and save reports'}</button>}
      </div>
      {sent && pre && !rv && (
        <section className="card">
          <h3>Seller wants the work done?</h3>
          <p className="small muted">Turn the priced work into a normal proposal they can sign now or by email.</p>
          <button className="primary" onClick={onMakeProposal}>Make a proposal from this work</button>
        </section>
      )}
    </div>
  );
}
