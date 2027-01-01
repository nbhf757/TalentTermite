import { useMemo } from 'react';
import SignaturePad from '../components/SignaturePad';
import { BUCKET_LABEL, REPORT_TEXT, WDI_KIND_LABEL, agentLabel, bucketLines, defaultBucket, lineLabel, listingFindings, mustCheck, priceShown, wdiProblems, type Bucket, type Listing, type Wdi } from '../lib/wdi';
import { pricedLines, type WdiInput } from '../lib/wdiSubmit';
import { zeroQtyProblems } from '../lib/pricing';
import { money } from '../lib/proposalDoc';

/** Last WDI step: the pre-listing report (pre-listing only), who gets it, the inspector's signature, and Send. */
export default function WdiReportScreen({ input, onChange, onSend, onMakeProposal, onDrawing }: {
  input: WdiInput; onChange: (w: Wdi) => void; onSend: () => void; onMakeProposal: () => void; onDrawing?: () => void;
}) {
  const { wdi: w, customer: c } = input;
  const up = (p: Partial<Wdi>) => onChange({ ...w, ...p });
  const upL = (p: Partial<Listing>) => up({ listing: { ...w.listing, ...p } });
  const pre = w.kind === 'prelisting';
  const priced = useMemo(() => (pre ? pricedLines(input) : []), [pre, input]);
  const byBucket = bucketLines(priced, w.listing.moves);
  const findings = useMemo(() => listingFindings(w, input.answers, byBucket.must.map(l => l.item.name)), [w, input.answers, byBucket.must]);
  const chk = useMemo(() => (pre ? mustCheck(w, input.answers, priced) : null), [pre, w, input.answers, priced]);
  const problems = [...wdiProblems(w, c), ...(chk?.problems ?? []), ...zeroQtyProblems(priced)];
  // Back to the drawing before the reports go to the office (Nathan 2026-12-15).
  if (!w.revise && !w.graphChecked) problems.push('Go back to the drawing and check it shows what you found, then tick "I checked the drawing".');
  const setCover = (id: string, v: string | null) => {
    // Picking work for a must-fix item moves that work into Must fix, so the item and its price line up.
    const moves = v ? { ...w.listing.moves, [v]: 'must' as Bucket } : w.listing.moves;
    const cover = { ...w.listing.cover };
    if (v === null) delete cover[id]; else cover[id] = v;
    upL({ cover, moves });
  };
  const sent = w.send?.status === 'sent' ? w.send : null;
  const locked = !!sent || w.send?.status === 'sending';
  const rv = w.revise;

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
        <section className="card">
          <h3>{REPORT_TEXT.must}</h3>
          <p className="small muted">Every item here has to match the work priced under "Our price to correct". If an item has no price, say why: the reason prints on the report so the agent isn't confused.</p>
          {chk!.termiteFound && !chk!.termiteTreated && (
            <div className="card" style={{ borderLeft: '4px solid var(--warn, #c2410c)' }}>
              <p className="small"><strong>The NPMA-33 lists termites.</strong> Add a termite treatment on the Work step, or explain why none is needed (for example, proof of an earlier treatment). Your note prints on the report.</p>
              <textarea rows={2} disabled={locked} value={w.listing.termiteWhy ?? ''} placeholder="For example: Sentricon active since 2023, service record attached"
                onChange={e => upL({ termiteWhy: e.target.value })} />
            </div>
          )}
          {!chk!.rows.length && <p className="small muted">Nothing here yet.</p>}
          {chk!.rows.map(r => {
            const pick = w.listing.cover?.[r.f.id];
            const termiteCovered = r.f.termite && !chk!.termiteTreated && !!chk!.termiteWhy;
            const needWhy = !r.by.length && !termiteCovered;
            return (
              <div key={r.f.id} style={{ padding: '6px 0', borderBottom: '1px solid #eee', opacity: r.dropped ? 0.55 : 1 }}>
                <div className="small"><strong>{r.ok ? '✓' : '⚠'}</strong> {r.f.text}</div>
                <div className="row-between small" style={{ gap: 8, marginTop: 4 }}>
                  <span className="muted">{r.by.length ? `Priced: ${r.by.map(l => l.item.name).join(', ')}` : termiteCovered ? 'Covered by the termite note' : 'No price yet'}</span>
                  <select disabled={locked} value={pick ?? 'auto'} onChange={e => setCover(r.f.id, e.target.value === 'auto' ? null : e.target.value)}>
                    <option value="auto">{r.f.fixes ? 'Match automatically' : 'Pick the work that fixes it'}</option>
                    {priced.map(l => <option key={l.key} value={l.key}>{l.item.name}</option>)}
                    <option value="">No price: explain</option>
                  </select>
                </div>
                {needWhy && <textarea rows={2} disabled={locked} style={{ marginTop: 4 }} value={w.listing.why?.[r.f.id] ?? ''}
                  placeholder="Why there is no price (prints on the report)"
                  onChange={e => upL({ why: { ...w.listing.why, [r.f.id]: e.target.value } })} />}
                {needWhy && !r.f.official && <label className="check small"><input type="checkbox" disabled={locked} checked={!!w.listing.drop?.[r.f.id]}
                  onChange={e => upL({ drop: { ...w.listing.drop, [r.f.id]: e.target.checked } })} />&nbsp;Leave this item off the report</label>}
                {needWhy && r.f.official && <p className="small muted" style={{ margin: '2px 0 0' }}>This is on the NPMA-33 or Moisture form, so it stays on the report with your note.</p>}
              </div>
            );
          })}
          {byBucket.must.length > 0 && <>
            <p className="small" style={{ marginTop: 8 }}><strong>Our price to correct</strong></p>
            {byBucket.must.map(l => <div key={l.key} className="row-between small"><span>{lineLabel(l)}{l.recurring ? ` (${l.recurring})` : ''}</span><span>{money(l.price)}</span></div>)}
          </>}
          <label className="block">Anything else that must be fixed<textarea rows={2} value={w.listing.must} disabled={locked}
            onChange={e => upL({ must: e.target.value })} placeholder="One per line" /></label>
        </section>
        <section className="card">
          <h3>{REPORT_TEXT.borderline}</h3>
          <p className="small muted">No prices here: the report names the possible fixes so it becomes a conversation. It also prints this, boxed and in bold:</p>
          <p className="small warn-text"><strong>{REPORT_TEXT.borderlineAlert}</strong></p>
          {findings.borderline.length ? <ul>{findings.borderline.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="small muted">Nothing here yet.</p>}
          {byBucket.borderline.length > 0 && <>
            <p className="small"><strong>Possible fixes (no price on the report)</strong></p>
            <ul className="small">{byBucket.borderline.map(l => <li key={l.key}>{lineLabel(l)}</li>)}</ul>
          </>}
          <label className="block">Other borderline items<textarea rows={2} value={w.listing.borderline} disabled={locked}
            onChange={e => upL({ borderline: e.target.value })} placeholder="One per line" /></label>
        </section>
        <section className="card">
          <h3>{REPORT_TEXT.home}</h3>
          <p className="small muted">Rodents, HVAC, plumbing, odd construction or repairs. The report says we are not home inspectors, HVAC, electrical, or structural engineers.</p>
          {findings.home.length ? <ul>{findings.home.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="small muted">Nothing here yet.</p>}
          {byBucket.home.length > 0 && byBucket.home.map(l => <div key={l.key} className="row-between small"><span>{l.item.name}</span><span>{priceShown(l.key, 'home', w.listing.showPrice) ? money(l.price) : 'call us'}</span></div>)}
          {([['hvac', 'Possible HVAC issues'], ['plumbing', 'Possible plumbing issues'], ['construction', 'Odd construction or repairs'], ['other', 'Anything else']] as const).map(([k, label]) =>
            <label key={k} className="block">{label}<textarea rows={2} value={w.listing[k]} disabled={locked} placeholder="One per line" onChange={e => upL({ [k]: e.target.value })} /></label>)}
        </section>
        {priced.length > 0 && <section className="card">
          <h3>Where each priced item goes</h3>
          <p className="small muted">From the Work step. Move an item to another section, or leave it off the report. Must fix always shows its price and borderline never does. For home-inspector items, tick "Show price" to print it; otherwise the report says to call us.</p>
          {priced.map(l => { const bk = w.listing.moves[l.key] ?? defaultBucket(l.item); return (
            <div key={l.key} className="row-between small" style={{ padding: '4px 0', gap: 8 }}>
              <span style={{ flex: 1 }}>{lineLabel(l)} · {money(l.price)}</span>
              {bk === 'home' && <label className="check"><input type="checkbox" disabled={locked} checked={priceShown(l.key, bk, w.listing.showPrice)}
                onChange={e => upL({ showPrice: { ...w.listing.showPrice, [l.key]: e.target.checked } })} />&nbsp;Show price</label>}
              <select disabled={locked} value={w.listing.moves[l.key] ?? defaultBucket(l.item)} onChange={e => upL({ moves: { ...w.listing.moves, [l.key]: e.target.value as Bucket } })}>
                {(Object.keys(BUCKET_LABEL) as Bucket[]).map(b => <option key={b} value={b}>{BUCKET_LABEL[b]}</option>)}
              </select>
            </div>
          ); })}
        </section>}
        {!priced.length && <p className="small warn-text">No prices yet. Add the work on the Work step to show prices on the report.</p>}
      </>}

      {!rv && <section className="card" style={w.graphChecked ? undefined : { borderLeft: '4px solid var(--warn, #c2410c)' }}>
        <h3>Before you send: the drawing</h3>
        <p className="small">{input.plan ? `The drawing goes ${pre ? 'on the pre-listing report' : 'with the reports as its own page'}.` : 'There is no drawing yet.'} Go back and make sure it shows the damage, rot (F), joists, termite evidence and anything else you found.</p>
        {onDrawing && <button disabled={locked} onClick={onDrawing}>Back to the drawing</button>}
        <label className="check"><input type="checkbox" disabled={locked} checked={!!w.graphChecked} onChange={e => up({ graphChecked: e.target.checked })} />
          &nbsp;I checked the drawing</label>
      </section>}

      <section className="card">
        <h3>Email draft for the office</h3>
        <label className="check"><input type="checkbox" disabled={locked} checked={w.emailAgent} onChange={e => up({ emailAgent: e.target.checked })} />
          &nbsp;{agentLabel(w.kind)}: {w.agent.email || <span className="warn-text">no email entered (Customer step)</span>}</label>
        <label className="check"><input type="checkbox" disabled={locked} checked={w.emailCustomer} onChange={e => up({ emailCustomer: e.target.checked })} />
          &nbsp;Customer: {c.email || <span className="muted">no email entered</span>}</label>
        <h3 style={{ marginTop: 12 }}>CompanyCam photo report</h3>
        <p className="small muted">A photo report PDF from CompanyCam goes on the draft. By default it's the photos taken today at the CompanyCam job with this address.</p>
        <label className="block small">CompanyCam job link (only if the address doesn't match)<input disabled={locked} value={w.companycam?.project ?? ''}
          placeholder="https://app.companycam.com/projects/..." onChange={e => up({ companycam: { project: e.target.value, all: !!w.companycam?.all } })} /></label>
        <label className="check small"><input type="checkbox" disabled={locked} checked={!!w.companycam?.all}
          onChange={e => up({ companycam: { project: w.companycam?.project ?? '', all: e.target.checked } })} />&nbsp;Use the job's photos from any day (newest 40), not just today</label>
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
