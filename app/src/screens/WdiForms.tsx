import { useEffect, useState } from 'react';
import { AREAS, OBSTRUCTIONS, REPAIR_BLOCKS, WDI_KIND_LABEL, agentLabel, blocksRelocation, readingsFromAnswers, wdiFee, type Check, type Moisture, type Npma, type Wdi, type WdiKind, type YesNo } from '../lib/wdi';
import type { Answers } from '../lib/inspection';
import { supabase } from '../lib/supabase';

const T = ({ v, onChange, rows = 2, placeholder }: { v: string; onChange: (s: string) => void; rows?: number; placeholder?: string }) =>
  <textarea rows={rows} style={{ width: '100%', boxSizing: 'border-box' }} value={v} placeholder={placeholder} onChange={e => onChange(e.target.value)} />;

/** On the Customer step: proposal or WDI inspection, and the WDI details. */
export function WdiSetup({ wdi, onChange }: { wdi: Wdi; onChange: (w: Wdi) => void }) {
  const up = (p: Partial<Wdi>) => onChange({ ...wdi, ...p });
  return (
    <section className="card">
      <h3>What is this visit?</h3>
      <div className="tabs">
        <button className={!wdi.on ? 'tab active' : 'tab'} onClick={() => up({ on: false })}>Proposal</button>
        <button className={wdi.on ? 'tab active' : 'tab'} onClick={() => up({ on: true })}>WDI inspection</button>
      </div>
      {wdi.on && <>
        <div className="tabs">
          {(Object.keys(WDI_KIND_LABEL) as WdiKind[]).map(k =>
            <button key={k} className={wdi.kind === k ? 'tab active' : 'tab'} onClick={() => up({
              kind: k,
              // Standard fee by kind ($55 pre-listing, $110 buyer side) unless the inspector already typed another one.
              fee: wdi.fee.trim() === '' || Number(wdi.fee) === wdiFee(wdi.kind) || Number(wdi.fee) === wdiFee('') ? String(wdiFee(k)) : wdi.fee,
              orderedBy: k === 'prelisting' ? 'seller' : wdi.orderedBy,
            })}>{WDI_KIND_LABEL[k]}</button>)}
        </div>
        {!wdi.kind && <p className="small warn-text">Pick pre-listing or buyer side.</p>}
        {wdi.kind === 'prelisting' && <p className="small muted">NPMA-33, Moisture form and the 27-point inspection, plus a report for the listing agent with prices.</p>}
        {wdi.kind === 'buyer' && <p className="small muted">NPMA-33 and Moisture form only.</p>}
        <p className="small muted">WDI reports always go out as Talent Pest Control.</p>
        {wdi.kind === 'prelisting'
          ? <p className="small">Ordered by the <strong>seller</strong> (pays at closing). Pre-listing is always the seller.</p>
          : <label className="block">Who ordered it (pays at closing)?
            <span className="tabs" style={{ marginBottom: 0 }}>
              {(['seller', 'buyer'] as const).map(o => <button key={o} className={wdi.orderedBy === o ? 'tab active' : 'tab'} onClick={() => up({ orderedBy: o })}>{o === 'seller' ? 'Seller' : 'Buyer'}</button>)}
            </span>
          </label>}
        {wdi.kind === 'buyer' && <label className="check"><input type="checkbox" checked={!!wdi.condo} onChange={e => up({ condo: e.target.checked })} /> Condo (FieldRoutes "Condo/Not Eligible" flag also counts; no buyer's warranty in the email)</label>}
        <div className="form-grid" style={{ marginTop: 10 }}>
          <label>Inspection fee ($)<input inputMode="decimal" value={wdi.fee} onChange={e => up({ fee: e.target.value })} /></label>
          {Number(wdi.fee) !== wdiFee(wdi.kind) && <label>Why not ${wdiFee(wdi.kind)}?<input value={wdi.feeNote} placeholder="e.g. Corry discount" onChange={e => up({ feeNote: e.target.value })} /></label>}
        </div>
      </>}
    </section>
  );
}

type AgentHit = { name: string; email: string | null; phone: string | null; source: string };

/** The agent, right after the property address (Nathan 2026-12-15). Fills in from the last WDI on this customer or
 *  address, or the FieldRoutes agent flag, when the boxes are empty. */
export function WdiAgent({ wdi, onChange, frId, address }: { wdi: Wdi; onChange: (w: Wdi) => void; frId: string | null; address: string }) {
  const [hit, setHit] = useState<AgentHit | null>(null);
  const a = wdi.agent;
  const setA = (p: Partial<Wdi['agent']>) => onChange({ ...wdi, agent: { ...a, ...p } });
  const empty = !a.name.trim() && !a.email.trim() && !a.phone.trim();
  useEffect(() => {
    if (!supabase || !wdi.on || (!frId && address.trim().length < 5)) { setHit(null); return; }
    let live = true;
    const t = setTimeout(() => {
      supabase!.rpc('wdi_agent_for', { p_fr: frId, p_address: address.trim() }).then(({ data }) => {
        if (!live) return;
        const r = (Array.isArray(data) ? data[0] : null) as AgentHit | null;
        setHit(r?.name ? r : null);
      });
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [wdi.on, frId, address]);
  // Fill empty boxes once a match comes back.
  useEffect(() => {
    if (hit && empty) setA({ name: hit.name, email: hit.email ?? '', phone: hit.phone ?? '' });
  }, [hit]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!wdi.on) return null;
  const same = hit && a.name.trim().toLowerCase() === hit.name.toLowerCase();
  return (
    <section className="card">
      <h3>{agentLabel(wdi.kind)}</h3>
      {hit && same && <p className="small muted">Filled in from the {hit.source}. Check it's still the agent on this deal.</p>}
      {hit && !same && <button className="link small" onClick={() => setA({ name: hit.name, email: hit.email ?? '', phone: hit.phone ?? '' })}>
        Use {hit.name} (from the {hit.source})</button>}
      <div className="form-grid">
        <label>Name<input value={a.name} onChange={e => setA({ name: e.target.value })} /></label>
        <label>Email<input type="email" value={a.email} onChange={e => setA({ email: e.target.value })} /></label>
        <label>Phone<input type="tel" value={a.phone} onChange={e => setA({ phone: e.target.value })} /></label>
      </div>
    </section>
  );
}

function CheckText({ label, c, onChange, placeholder }: { label: string; c: Check; onChange: (c: Check) => void; placeholder?: string }) {
  return (
    <div style={{ margin: '8px 0' }}>
      <label className="check"><input type="checkbox" checked={c.on} onChange={e => onChange({ ...c, on: e.target.checked })} /> {label}</label>
      {c.on && <T v={c.text} onChange={text => onChange({ ...c, text })} placeholder={placeholder ?? 'Description and location'} />}
    </div>
  );
}

export function NpmaScreen({ wdi, onChange }: { wdi: Wdi; onChange: (w: Wdi) => void }) {
  const n = wdi.npma;
  const up = (p: Partial<Npma>) => onChange({ ...wdi, npma: { ...n, ...p } });
  return (
    <div className="screen">
      <h2>NPMA-33 Wood Destroying Insect Report</h2>
      <p className="small muted">Company, license, address and your inspector license fill in automatically. You sign once on the Report step.</p>
      <section className="card">
        <label className="block">Structure(s) inspected<input value={n.structures} onChange={e => up({ structures: e.target.value })} placeholder="e.g. House, detached shed" /></label>
      </section>

      <section className="card">
        <h3>Section II. Inspection findings</h3>
        <label className="check"><input type="radio" checked={n.visible === false} onChange={() => up({ visible: false, live: { ...n.live, on: false }, evidence: { ...n.evidence, on: false }, damage: { ...n.damage, on: false } })} /> <span>A. <strong>No visible</strong> evidence of wood destroying insects was observed.</span></label>
        <label className="check"><input type="radio" checked={n.visible === true} onChange={() => up({ visible: true })} /> <span>B. <strong>Visible</strong> evidence of wood destroying insects was observed.</span></label>
        {n.visible && <div style={{ paddingLeft: 18 }}>
          <CheckText label="1. Live insects" c={n.live} onChange={live => up({ live })} />
          <CheckText label="2. Dead insects, insect parts, frass, shelter tubes, exit holes, or staining" c={n.evidence} onChange={evidence => up({ evidence })} placeholder="e.g. Termite shelter tubes in back left corner of crawlspace" />
          <CheckText label="3. Visible damage from wood destroying insects" c={n.damage} onChange={damage => up({ damage })} />
        </div>}
      </section>

      <section className="card">
        <h3>Section III. Recommendations</h3>
        <CheckText label="No action and/or treatment recommended" c={n.noAction} onChange={noAction => up({ noAction, recommend: noAction.on ? { ...n.recommend, on: false } : n.recommend })}
          placeholder={n.visible ? 'Required when B is checked, e.g. Sentricon installed by Talent on 12/02/26' : 'Optional'} />
        <CheckText label="Recommended action(s) and/or treatment(s) for the control of:" c={n.recommend} onChange={recommend => up({ recommend, noAction: recommend.on ? { ...n.noAction, on: false } : n.noAction })}
          placeholder="e.g. Subterranean termites" />
      </section>

      <section className="card">
        <h3>Section IV. Obstructions and inaccessible areas</h3>
        <p className="small muted">Check each area that was obstructed, then tap the reasons.</p>
        {AREAS.map(([k, label]) => {
          const a = n.areas[k];
          const set = (p: Partial<typeof a>) => up({ areas: { ...n.areas, [k]: { ...a, ...p } } });
          return (
            <div key={k} style={{ borderTop: '1px solid var(--line)', padding: '6px 0' }}>
              <label className="check"><input type="checkbox" checked={a.on} onChange={e => set({ on: e.target.checked })} /> <strong>{label}</strong>
                {a.on && a.codes.length > 0 && <span className="small muted">&nbsp;{[...a.codes].sort((x, y) => x - y).join(',')}</span>}</label>
              {a.on && <>
                <div className="chips" style={{ margin: '6px 0' }}>
                  {OBSTRUCTIONS.map((o, i) => {
                    const code = i + 1, on = a.codes.includes(code);
                    return <button key={code} className={on ? 'chip on' : 'chip'} style={{ fontSize: 12 }}
                      onClick={() => set({ codes: on ? a.codes.filter(c => c !== code) : [...a.codes, code] })}>{code}. {o}</button>;
                  })}
                </div>
                <input style={{ width: '100%', boxSizing: 'border-box' }} value={a.text} placeholder={k === 'other' ? 'What area? e.g. Shed' : 'Anything to write out (optional)'} onChange={e => set({ text: e.target.value })} />
              </>}
            </div>
          );
        })}
      </section>

      <section className="card">
        <h3>Section V. Additional comments</h3>
        <T rows={3} v={n.comments} onChange={comments => up({ comments })} />
        <label className="block">Attachments<input value={n.attachments} placeholder="e.g. Moisture report, photos" onChange={e => up({ attachments: e.target.value })} /></label>
      </section>
    </div>
  );
}

function YN({ label, v, onChange }: { label: string; v: YesNo; onChange: (v: boolean) => void }) {
  return (
    <div className="row-between" style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
      <span style={{ flex: 1 }}>{label}</span>
      <span style={{ display: 'flex', gap: 6 }}>
        <button className={v === true ? 'opt active' : 'opt'} onClick={() => onChange(true)}>Yes</button>
        <button className={v === false ? 'opt active' : 'opt'} onClick={() => onChange(false)}>No</button>
      </span>
    </div>
  );
}

export function MoistureScreen({ wdi, onChange, answers }: { wdi: Wdi; onChange: (w: Wdi) => void; answers: Answers }) {
  const m = wdi.moisture;
  const up = (p: Partial<Moisture>) => onChange({ ...wdi, moisture: { ...m, ...p } });
  const fromPoints = wdi.kind === 'prelisting' ? readingsFromAnswers(answers) : null;
  return (
    <div className="screen">
      <h2>Moisture Inspection Report</h2>
      <p className="small muted">Fee prints as ${wdi.fee || wdiFee(wdi.kind)}. You sign once on the Report step.</p>
      <section className="card">
        <h3>Below the floor level of the first main floor</h3>
        <YN label="Evidence of wood destroying fungi" v={m.fungi} onChange={fungi => up({ fungi })} />
        <YN label="Evidence of excessive moisture conditions (describe under comments)" v={m.excessive} onChange={excessive => up({ excessive })} />
        <YN label="Visible damaged wooden members caused by fungi" v={m.damaged} onChange={damaged => up({ damaged, correction: damaged ? m.correction : '' })} />
        {m.damaged && <div style={{ paddingTop: 6 }}>
          <p className="small"><strong>That damage will:</strong></p>
          {([['this', 'Be corrected or has been corrected by this company'], ['another', 'Be corrected by another company (see attached contract)'],
            ['not', 'NOT be corrected by this company; damage should be evaluated by a qualified building expert']] as const).map(([k, t]) =>
            <label key={k} className="check"><input type="radio" checked={m.correction === k} onChange={() => up({ correction: k })} /> {t}</label>)}
        </div>}
        <YN label="Were any areas of the understructure obstructed or inaccessible? (describe under comments)" v={m.obstructed} onChange={obstructed => up({ obstructed })} />
      </section>
      <section className="card">
        <h3>Obstructions to potential repairs</h3>
        <p className="small muted">Things we can see but can't fix until they are remedied. Prints in the comments{wdi.kind === 'prelisting' ? ', on the pre-listing report' : ''} and in the email.</p>
        {REPAIR_BLOCKS.map(x => {
          const on = (m.repairBlocks ?? []).includes(x);
          return <label key={x} className="check"><input type="checkbox" checked={on} onChange={() => {
            const repairBlocks = on ? (m.repairBlocks ?? []).filter(y => y !== x) : [...(m.repairBlocks ?? []), x];
            up({ repairBlocks, blocksRepairs: blocksRelocation({ repairBlocks }) });
          }} /> {x}</label>;
        })}
        {(m.repairBlocks ?? []).length > 0 && <T v={m.repairBlocksText ?? ''} onChange={repairBlocksText => up({ repairBlocksText })} placeholder="Where, and anything else (e.g. 12 inch clearance under the back bedroom)" />}
        {blocksRelocation(m) && <p className="small muted">Plumbing, wiring or HVAC: the email also gets the office's relocation notice.</p>}
      </section>
      <section className="card">
        <h3>Wood moisture readings</h3>
        <div className="form-grid">
          <label>Lowest (%)<input inputMode="decimal" value={m.readingLow} onChange={e => up({ readingLow: e.target.value })} /></label>
          <label>Highest (%)<input inputMode="decimal" value={m.readingHigh} onChange={e => up({ readingHigh: e.target.value })} /></label>
        </div>
        {fromPoints && (fromPoints.low !== m.readingLow || fromPoints.high !== m.readingHigh) &&
          <button className="link" onClick={() => up({ readingLow: fromPoints.low, readingHigh: fromPoints.high })}>Use the 27-point readings ({fromPoints.low}% to {fromPoints.high}%)</button>}
        <p className="small muted">Printed in the comments, e.g. "Moisture readings range from 13.7% to 16.8%."</p>
      </section>
      <section className="card">
        <h3>Comments</h3>
        <T rows={3} v={m.comments} onChange={comments => up({ comments })} placeholder="e.g. Ductwork, plumbing, wiring, insulation present throughout crawlspace. Fungus observed; recommend treating all exposed wood." />
      </section>
    </div>
  );
}
