import type { PhotoCheck } from '../lib/photoInspection';
import { useEffect, useMemo, useState } from 'react';
import type { Section, Totals } from '../lib/footprint';
import type { BookItem, PriceBook } from '../lib/priceBook';
import {
  APPROVERS, zeroQtyProblems, defaultQty, downPayment, lineTotal, MILITARY_PCT, isCustomItem, isRepPriced, canBillQuarterly, quote, recurringSummary, withOverride, type PriceOverride,
} from '../lib/pricing';
import type { Suggestion } from '../lib/suggestions';
import { DUMPSTER, encapsulationIncludes, includedWithEncapsulation, isEncapsulation, isVaporBarrier, realEstateOnlyBarrier, TAPED_BARRIER, TOP_DOWN_SUBFLOOR, VARIANTS, withTapedBarrier } from '../lib/variants';
import { isPermitItem, needsPermit, permitLocked, PULL_PERMIT, withAutoPermit } from '../lib/permit';
import ProposalExtras from '../components/ProposalExtras';
import RepPhotos from '../components/RepPhotos';
import type { View3d } from '../lib/crawl3d';
import type { RepPhoto } from '../lib/repPhotos';
import type { Photo } from '../lib/pastWork';
import { cleanTimeline, workDates } from '../lib/contract';
import { buildPackages, defaultPackaging, PACKAGE_DEFS, type PackageKey, type Packaging, type PkgKey } from '../lib/packages';
import type { Bundle } from '../lib/priceBook';

export type WorkLine = { key: string; itemId: string; qty: number | null; note?: string; variant?: string; autoPermit?: boolean } & PriceOverride; // qty null = follow the drawing; autoPermit = added for piers/beam replacement
export type Work = {
  lines: WorkLine[]; discountPct: number; approver: string; down: { amount?: number; pct?: number }; packaging?: Packaging; topDownAck?: boolean;
  military?: boolean;   // military discount: under 10% doesn't flag the manager
  ventCount?: number;   // required with encapsulation
  education?: string[]; // educational content ids attached to the end of the proposal
  pastWorkPicks?: Record<string, string[]>; // past-work photos the rep picked, by line key (none by default; Nathan 2026-12-10)
  /** Real estate repairs: real estate prices, due at closing, no down payment (Nathan 2026-12-15). */
  closing?: boolean;
  timeline?: { startWeeks?: number; workDays?: number }; // start and completion dates on the contract, from the day it is signed (Nathan 2026-12-29)
  view3d?: View3d; // 3D crawl space for the customer: on or off, crawl height, joist direction (Nathan 2026-12-24)
  photoCheck?: PhotoCheck; // what this home's CompanyCam photos show, for the rep only (Nathan 2026-12-24)
  repPhotos?: RepPhoto[]; // rep's own photos of this home with a note, on the customer's copy (Nathan 2026-12-15)
};
export const emptyWork = (): Work => ({ lines: [], discountPct: 0, approver: '', down: {}, packaging: defaultPackaging() });

const GROUPS: { key: string; title: string; sections: BookItem['section'][] }[] = [
  { key: 'foundation', title: 'Foundation', sections: ['foundation'] },
  { key: 'moisture', title: 'Moisture', sections: ['moisture'] },
  { key: 'pest', title: 'Pest', sections: ['pest', 'attic'] },
  { key: 'recurring', title: 'Ongoing services', sections: ['recurring'] },
];
const INTERVAL: Record<string, string> = { month: '/mo', quarter: '/qtr', year: '/yr', service: '/service' };
const EVERY: Record<string, string> = { month: 'Monthly', quarter: 'Quarterly', year: 'Yearly', service: 'Per service' };
const $ = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export default function WorkScreen({ book, totals, suggestions, work, onChange, photos = [], extrasFor = 'proposal', property, spotsFrom }: {
  book: PriceBook; totals: Totals; suggestions: Suggestion[]; work: Work; onChange: (w: Work) => void; photos?: Photo[];
  property?: { address: string; city: string }; // customer address, for this home's CompanyCam photos
  spotsFrom?: Section[]; // the drawing, when it has enough for the 3D view: each photo can be tied to a spot on it
  extrasFor?: string; // 'proposal', or 'pre-listing report' on a WDI (Nathan 2026-12-11)
}) {
  const byId = useMemo(() => new Map(book.items.map(i => [i.id, i])), [book]);
  const byName = useMemo(() => new Map(book.items.map(i => [i.name, i])), [book]);
  const [picker, setPicker] = useState<Record<string, string>>({});

  const lines = work.lines.flatMap(l => {
    const base = byId.get(l.itemId);
    if (!base) return [];
    const item = withOverride(base, l);
    const qty = l.qty ?? defaultQty(item, totals);
    return [{ ...l, item, qty, total: lineTotal({ item, qty }) }];
  });
  const q = quote(lines.map(l => ({ item: l.item, qty: l.qty })), work.discountPct, { military: work.military, noDown: !!work.closing });
  const hasEncap = lines.some(l => isEncapsulation(l.item.name));
  // Homeowners only get a vapor barrier with taped seams (Nathan 2026-12-23).
  const untaped = (name: string) => !book.realEstate && realEstateOnlyBarrier(name);
  const allowed = (i: BookItem) => !(hasEncap && includedWithEncapsulation(i.name)) && !untaped(i.name);
  const dp = downPayment(q.total, work.down, q.requiredDown);
  const ongoing = recurringSummary(lines.map(l => l.item), work.military ? MILITARY_PCT : 0);

  // Piers or a beam replacement add the $500 Pull Permit line by themselves (Nathan 2026-12-18).
  const permitItem = byName.get(PULL_PERMIT) ?? byName.get('Permit');
  const nameOf = (id: string) => byId.get(id)?.name;
  const permitted = (ls: WorkLine[]) => withAutoPermit(ls, nameOf, permitItem?.id);
  const set = (patch: Partial<Work>) => onChange({ ...work, ...patch, ...(patch.lines ? { lines: permitted(patch.lines) } : {}) });
  // A draft saved before this rule (or before prices loaded) gets its permit when opened.
  const permitFix = permitted(work.lines);
  useEffect(() => { if (permitFix !== work.lines) onChange({ ...work, lines: permitFix }); });
  const permitStuck = permitLocked(work.lines, nameOf);
  /** The lines after adding one item, by the usual rules (null = can't add it). */
  const withItem = (cur: WorkLine[], picked: BookItem): WorkLine[] | null => {
    // A package with the staked barrier adds the taped one on a homeowner job.
    const item = untaped(picked.name) ? byName.get(TAPED_BARRIER) : picked;
    if (!item) return null;
    // Hourly work can be added more than once (each with its own hours, rate and description).
    const hasEncapNow = cur.some(l => isEncapsulation(byId.get(l.itemId)?.name ?? ''));
    if ((item.unit !== 'hour' && !isCustomItem(item) && cur.some(l => l.itemId === item.id)) || (hasEncapNow && includedWithEncapsulation(item.name))) return null;
    // One vapor barrier and one encapsulation per job; encapsulation replaces the items it includes.
    const keep = cur.filter(l => {
      const n = byId.get(l.itemId)?.name ?? '';
      if (isVaporBarrier(item.name) && isVaporBarrier(n)) return false;
      if (isEncapsulation(item.name) && (isEncapsulation(n) || includedWithEncapsulation(n))) return false;
      return true;
    });
    return [...keep, { key: crypto.randomUUID(), itemId: item.id, qty: item.unit === 'hour' || isCustomItem(item) ? 1 : null }];
  };
  const addItem = (item: BookItem) => { const next = withItem(work.lines, item); if (next) set({ lines: next }); };
  // Bundle packages (Ricky's feedback, Nathan 2026-12-18): every item in one tap, shown to the customer as one package.
  const bundleKey = (b: Bundle) => `b:${b.id}` as PkgKey;
  const addBundle = (b: Bundle) => {
    let cur = work.lines;
    const pk = work.packaging ?? defaultPackaging();
    const moves = { ...pk.moves };
    for (const id of b.item_ids) {
      const item = byId.get(id); if (!item) continue;
      const have = cur.find(l => l.itemId === id && item.unit !== 'hour' && !isCustomItem(item));
      if (have) { moves[have.key] = bundleKey(b); continue; } // already on the proposal: move it into the bundle
      const next = withItem(cur, item); if (!next) continue;
      cur = next; moves[next[next.length - 1].key] = bundleKey(b);
    }
    set({ lines: cur, packaging: { ...pk, moves, bundles: { ...pk.bundles, [bundleKey(b)]: { name: b.name, pitch: b.pitch } } } });
  };
  const bundleOn = (b: Bundle) => { const k = bundleKey(b), pk = work.packaging; return !!pk?.bundles?.[k] && work.lines.some(l => pk.moves[l.key] === k); };
  const patchLine = (key: string, p: Partial<WorkLine>) => set({ lines: work.lines.map(l => (l.key === key ? { ...l, ...p } : l)) });

  const pending = suggestions.filter(s => s.itemNames.some(n => { const i = byName.get(n); return i && allowed(i) && !work.lines.some(l => l.itemId === i.id); }) || (!s.itemNames.length && s.note));

  return (
    <div className="screen">
      <h2>Recommended work</h2>
      {book.source !== 'live' && (
        <p className="muted small">{book.source === 'cache'
          ? `Using saved prices from ${new Date(book.loadedAt!).toLocaleDateString()}. They refresh when you're online.`
          : "Prices haven't downloaded to this device yet. Connect to the internet once and they'll load and stay for offline use."}</p>
      )}

      {extrasFor === 'pre-listing report' && (() => {
        // Minimum to pass the WDI (Nathan 2026-12-15): usually only these, at real estate prices.
        const min = book.items.filter(i => /^Vapor Barrier \(10 mil\), staked$|^Termidor|^Sentricon Real Estate|^Fungus\/Beetle/.test(i.name));
        return (
          <section className="card suggest">
            <h3>Minimum to pass the WDI</h3>
            <p className="small">Price only what's needed to pass. Usually: a new 10 mil vapor barrier, staked (not taped seams); a termite treatment (Termidor liquid, the slab version on slab homes, or Sentricon RE); and a fungus treatment. Real estate prices are used, and everything here goes under Must fix on the report.</p>
            <span className="chips">{min.filter(i => allowed(i) && !work.lines.some(l => l.itemId === i.id)).map(i =>
              <button key={i.id} className="chip" onClick={() => addItem(i)}>+ {i.name}</button>)}</span>
          </section>
        );
      })()}

      {(book.bundles ?? []).some(b => b.item_ids.some(id => byId.has(id))) && (
        <section className="card suggest">
          <h3>Packages</h3>
          <p className="small">Add a whole package with one tap. The customer sees it as one package with one price, not item by item.</p>
          <span className="chips">{(book.bundles ?? []).filter(b => b.item_ids.some(id => byId.has(id))).map(b => (
            <button key={b.id} className="chip" disabled={bundleOn(b)} title={b.item_ids.map(id => byId.get(id)?.name).filter(Boolean).join(', ')}
              onClick={() => addBundle(b)}>{bundleOn(b) ? '✓' : '+'} {b.name}</button>))}</span>
        </section>
      )}

      {pending.length > 0 && (
        <section className="card suggest">
          <h3>From the inspection</h3>
          {pending.map(s => (
            <div key={s.point} className="suggest-row">
              <span>{s.reason}{s.note ? ` (${s.note})` : ''}</span>
              <span className="chips">
                {s.itemNames.map(n => byName.get(n)).filter((i): i is BookItem => !!i && allowed(i) && !work.lines.some(l => l.itemId === i.id))
                  .map(i => <button key={i.id} className="chip" onClick={() => addItem(i)}>+ {i.name}</button>)}
              </span>
            </div>
          ))}
        </section>
      )}

      {GROUPS.map(g => {
        const gl = lines.filter(l => g.sections.includes(l.item.section));
        const options = book.items.filter(i => g.sections.includes(i.section) && i.unit !== 'hour' && !isCustomItem(i) && allowed(i) && !work.lines.some(l => l.itemId === i.id));
        const hourly = book.items.find(i => i.unit === 'hour' && g.sections.includes(i.section));
        const custom = book.items.find(i => isCustomItem(i) && g.sections.includes(i.section));
        return (
          <section key={g.key} className="card">
            <h3>{g.title}</h3>
            {gl.map(l => (
              <div key={l.key} className="line">
                <div className="line-name">
                  {l.item.name}
                  {l.item.rep_notes && <div className="muted small">{l.item.rep_notes}</div>}
                  {isPermitItem(l.item.name) && permitStuck && <div className="muted small">Added automatically: piers, beams and strong posts need a permit.</div>}
                  {untaped(l.item.name) && (
                    <div className="warn small">Homeowner jobs need taped seams. {byName.get(TAPED_BARRIER) && (
                      <button className="chip" onClick={() => set({ lines: withTapedBarrier(work.lines, nameOf, byName.get(TAPED_BARRIER)!.id) })}>Change to taped seams</button>)}</div>
                  )}
                </div>
                {g.key === 'recurring' ? (() => {
                  const b = byId.get(l.itemId)!;
                  return (
                    <div className="line-qty small ongoing-prices">
                      <label>Initial $<PriceInput value={l.initialPrice} book={b.initial_price ?? 0} onChange={v => patchLine(l.key, { initialPrice: v })} /></label>
                      {b.recurring_price != null && (
                        <label>{EVERY[b.recurring_interval ?? ''] ?? 'Recurring'} $
                          <PriceInput value={l.recurringPrice} book={b.recurring_price} onChange={v => patchLine(l.key, { recurringPrice: v })} /></label>
                      )}
                      {canBillQuarterly(b) && (
                        <label className="check">
                          <input type="checkbox" checked={l.billing === 'quarter'} onChange={e => patchLine(l.key, { billing: e.target.checked ? 'quarter' : undefined })} />
                          Bill quarterly ({$((l.recurringPrice ?? b.recurring_price ?? 0) * 3)} a quarter)
                        </label>
                      )}
                    </div>
                  );
                })() : isCustomItem(l.item) ? (
                  <div className="line-qty small hourly">
                    <label className={`hourly-desc${(l.note ?? '').trim() ? '' : ' warn'}`}>What we'll do (prints on the proposal)
                      <textarea rows={4} value={l.note ?? ''} placeholder="e.g. Screen in the area under the back deck with galvanized hardware cloth" onChange={e => patchLine(l.key, { note: e.target.value })} /></label>
                    <label className={l.customPrice ? '' : 'warn'}>Price $<PriceInput value={l.customPrice} book={0} onChange={v => patchLine(l.key, { customPrice: v })} /></label>
                    <span className="muted">Nathan and John get an email about custom prices.</span>
                  </div>
                ) : isRepPriced(byId.get(l.itemId)) ? (
                  <div className="line-qty small hourly">
                    <label>Price $<PriceInput value={l.customPrice} book={byId.get(l.itemId)!.unit_price} onChange={v => patchLine(l.key, { customPrice: v })} /></label>
                    <span className="muted">You can change this price.</span>
                  </div>
                ) : l.item.unit === 'hour' ? (() => {
                  const b = byId.get(l.itemId)!;
                  return (
                    <div className="line-qty small hourly">
                      <label>Man-hours<QtyInput value={l.qty} onChange={qty => patchLine(l.key, { qty: qty ?? 1 })} /></label>
                      <label>$ per hour<PriceInput value={l.hourlyRate} book={b.unit_price} onChange={v => patchLine(l.key, { hourlyRate: v })} /></label>
                      <label className={`hourly-desc${(l.note ?? '').trim() ? '' : ' warn'}`}>Description (prints on the proposal)
                        <input value={l.note ?? ''} placeholder="e.g. Remove debris and old ductwork from the crawl space" onChange={e => patchLine(l.key, { note: e.target.value })} /></label>
                    </div>
                  );
                })() : (
                  <label className="line-qty">{l.item.unit === 'lump' ? 'qty' : l.item.unit}
                    <QtyInput value={l.qty} onChange={qty => patchLine(l.key, { qty })} />
                  </label>
                )}
                {VARIANTS[l.item.name] && (
                  <select value={l.variant ?? VARIANTS[l.item.name][0].key} onChange={e => patchLine(l.key, { variant: e.target.value })}>
                    {VARIANTS[l.item.name].map(v => <option key={v.key} value={v.key}>{v.label}</option>)}
                  </select>
                )}
                {zeroQtyProblems([l]).length > 0 && <span className="warn small">Type the quantity</span>}
                <strong className="line-total">{$(l.total)}</strong>
                {isPermitItem(l.item.name) && permitStuck
                  ? <span className="muted small" title="Piers, beams and strong posts need a permit">auto</span>
                  : <button className="x" title="Remove" onClick={() => set({ lines: work.lines.filter(x => x.key !== l.key) })}>×</button>}
              </div>
            ))}
            {g.key === 'moisture' && hasEncap && (
              <div className="encap-box small">
                <p>{encapsulationIncludes(work.ventCount)} These aren't added separately.</p>
                <label className={work.ventCount ? '' : 'warn'}>Number of crawl space vents
                  <input inputMode="numeric" style={{ width: 70 }} value={work.ventCount ?? ''}
                    onChange={e => { const n = parseInt(e.target.value, 10); set({ ventCount: n > 0 ? n : undefined }); }} />
                </label>
              </div>
            )}
            {g.key === 'moisture' && !book.realEstate && !hasEncap && (
              <p className="muted small">Homeowners get a vapor barrier with taped seams only. For real estate repairs, tick "Real estate repairs" under Down payment to use the staked one.</p>
            )}
            <div className="row add-line">
              <select value={picker[g.key] ?? ''} onChange={e => setPicker({ ...picker, [g.key]: e.target.value })}>
                <option value="">Add {g.title.toLowerCase()} item…</option>
                {options.map(i => <option key={i.id} value={i.id}>{i.name} ({$(i.section === 'recurring' ? (i.initial_price ?? i.recurring_price ?? 0) : i.unit_price)}{i.unit !== 'each' && i.unit !== 'lump' && i.section !== 'recurring' ? '/' + i.unit : ''})</option>)}
              </select>
              <button disabled={!picker[g.key]} onClick={() => { const i = byId.get(picker[g.key]); if (i) addItem(i); setPicker({ ...picker, [g.key]: '' }); }}>Add</button>
              {hourly && <button onClick={() => addItem(hourly)}>+ Hourly work</button>}
              {custom && <button onClick={() => addItem(custom)}>+ Custom item</button>}
            </div>
          </section>
        );
      })}

      {lines.length > 0 && (() => {
        const pk = work.packaging ?? defaultPackaging();
        const setPk = (patch: Partial<Packaging>) => set({ packaging: { ...pk, ...patch } });
        const packages = buildPackages(lines, pk, work.military ? MILITARY_PCT : 0); // lines carry variant
        return (
          <section className="card">
            <h3>Packages the customer will see</h3>
            <p className="muted small">Work is bundled automatically. The proposal shows what each package includes, not a price per item.</p>
            {packages.map(p => (
              <div key={p.key} className="pkg-edit">
                <input className="pkg-name" value={pk.names[p.key] ?? p.name}
                  onChange={e => setPk({ names: { ...pk.names, [p.key]: e.target.value } })} />
                {/* Rep's own description under the package name (Ricky Schmitt 2026-12-28). Clear it to go back to ours. */}
                <textarea className="pkg-pitch" rows={2} value={pk.pitches?.[p.key] ?? p.pitch} aria-label="Package description"
                  onChange={e => setPk({ pitches: { ...(pk.pitches ?? {}), [p.key]: e.target.value } })} />
                {p.lines.map(l => (
                  <div key={l.key} className="pkg-line">
                    <span>{l.item.name}</span>
                    <select value={p.key} onChange={e => setPk({ moves: { ...pk.moves, [l.key]: e.target.value as PkgKey } })}>
                      {Object.entries(pk.bundles ?? {}).map(([k, b]) => <option key={k} value={k}>{b.name.replace(' Package', '')}</option>)}
                      {(Object.keys(PACKAGE_DEFS) as PackageKey[]).map(k => <option key={k} value={k}>{PACKAGE_DEFS[k].name.replace(' Package', '')}</option>)}
                    </select>
                  </div>
                ))}
                {pk.showPackagePrices && <div className="small"><strong>{$(p.price)}</strong>{Object.entries(p.recurring).map(([k, v]) => <span key={k}> + {$(v)}{INTERVAL[k]}</span>)}</div>}
              </div>
            ))}
            <label className="check small"><input type="checkbox" checked={pk.combineWater} onChange={e => setPk({ combineWater: e.target.checked })} />
              Combine water management with moisture control</label>
            <label className="check small"><input type="checkbox" checked={pk.showPackagePrices} onChange={e => setPk({ showPackagePrices: e.target.checked })} />
              Show a price for each package (otherwise one total)</label>
          </section>
        );
      })()}

      {lines.some(l => l.item.name === TOP_DOWN_SUBFLOOR) && (
        <section className="card flag">
          <h3>Top-down subfloor</h3>
          <p className="small">Make sure demo is covered and the dumpster fee is included. The proposal tells the customer they are responsible for replacing the finished flooring.</p>
          {!lines.some(l => l.item.name === DUMPSTER) && byName.get(DUMPSTER) && (
            <button className="chip" onClick={() => addItem(byName.get(DUMPSTER)!)}>+ {DUMPSTER}</button>
          )}
          <label className="check small"><input type="checkbox" checked={!!work.topDownAck} onChange={e => set({ topDownAck: e.target.checked })} />
            Demo and dumpster are covered, and I told the customer about the flooring</label>
        </section>
      )}

      <section className="card summary">
        <div className="sum-row"><span>Subtotal</span><span>{$(q.subtotal)}</span></div>
        <div className="sum-row">
          <label className="inline">Discount %
            <input inputMode="decimal" value={work.discountPct || ''} onChange={e => set({ discountPct: Math.min(Number(e.target.value) || 0, 100), approver: '' })} />
          </label>
          <span>−{$(q.discountAmount)}</span>
        </div>
        <label className="check small"><input type="checkbox" checked={!!work.military} onChange={e => set({ military: e.target.checked, discountPct: e.target.checked ? MILITARY_PCT : 0, approver: '' })} />
          Military discount</label>
        {work.military && <p className="muted small">Military is {MILITARY_PCT}% on its own. Adding an incentive? Type the combined percent above, for example 15.</p>}
        {q.discountStatus === 'manager_flag' && <p className="warn">Over 5%: your manager will be flagged.</p>}
        {q.discountStatus === 'needs_approval' && (
          <label className="block warn">{q.discountPct}% needs approval from
            <select value={work.approver} onChange={e => set({ approver: e.target.value })}>
              <option value="">Choose…</option>{APPROVERS.map(a => <option key={a}>{a}</option>)}
            </select>
          </label>
        )}
        <div className="sum-row total"><span>Total Investment{Object.keys(ongoing).length ? ' (one-time and start-up)' : ''}</span><span>{$(q.total)}</span></div>
        {Object.entries(ongoing).map(([k, v]) => (
          <div key={k} className="sum-row muted"><span>Ongoing after the job</span><span>{$(v)}{INTERVAL[k]}</span></div>
        ))}

        <h3>Down payment</h3>
        <label className="check small"><input type="checkbox" checked={!!work.closing} onChange={e => set({ closing: e.target.checked, down: {} })} />
          Real estate repairs: real estate prices, paid at closing, no down payment</label>
        {work.closing ? <div className="sum-row"><span>Balance due at closing</span><span>{$(q.total)}</span></div> : <>
        {q.requiredDownPct > 0 && <p className="small">Jobs over $4,000 need {q.requiredDownPct}% down ({$(q.requiredDown)}), unless the whole job is financed.</p>}
        <div className="row">
          <label>Amount ($)
            <input inputMode="decimal" value={work.down.amount ?? (work.down.pct != null ? dp.amount : '')}
              onChange={e => set({ down: e.target.value === '' ? {} : { amount: Number(e.target.value) } })} />
          </label>
          <label>or Percent (%)
            <input inputMode="decimal" value={work.down.pct ?? (work.down.amount != null ? dp.pct : '')}
              onChange={e => set({ down: e.target.value === '' ? {} : { pct: Number(e.target.value) } })} />
          </label>
          <button onClick={() => set({ down: { pct: q.requiredDownPct || 25 } })}>Use {q.requiredDownPct || 25}%</button>
        </div>
        <div className="sum-row"><span>Balance due at completion</span><span>{$(dp.balance)}</span></div>
        {dp.belowRequired && <p className="warn">Down payment is below the required {$(q.requiredDown)}. Financing the whole job? Then no down payment is needed: pick financing on the Proposal step.</p>}
        </>}
        {extrasFor === 'proposal' && (() => {
          const t = cleanTimeline(work.timeline), d = workDates(new Date(), t);
          const put = (k: 'startWeeks' | 'workDays') => (e: { target: { value: string } }) => set({ timeline: { ...t, [k]: Number(e.target.value) } });
          return <>
            <h3>Start and completion dates</h3>
            <p className="small">Virginia requires both on the contract. They count from the day the customer signs.</p>
            <div className="row">
              <label>Work starts<select value={t.startWeeks} onChange={put('startWeeks')}>{[1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 26].map(n => <option key={n} value={n}>{n} {n === 1 ? 'week' : 'weeks'} after signing</option>)}</select></label>
              <label>Job takes<select value={t.workDays} onChange={put('workDays')}>{[1, 2, 3, 4, 5, 7, 10, 15, 20, 30].map(n => <option key={n} value={n}>{n} {n === 1 ? 'workday' : 'workdays'}</option>)}</select></label>
            </div>
            <p className="small muted">If signed today: start about {d.start}, done about {d.done}. Finishing later than that needs a signed change.</p>
          </>;
        })()}
      </section>
      <ProposalExtras items={lines.map(l => ({ key: l.key, name: l.item.name }))} photos={photos}
        education={work.education} onEducation={ids => set({ education: ids })}
        picks={work.pastWorkPicks} onPicks={p => set({ pastWorkPicks: p })} what={extrasFor} />
      <RepPhotos list={work.repPhotos ?? []} onChange={l => set({ repPhotos: l })} what={extrasFor} property={property} spotsFrom={spotsFrom} />
    </div>
  );
}

/** No down payment is required when it's paid at closing or the whole job is financed (Nathan 2026-12-15). */
export const noDownNeeded = (work: Pick<Work, 'closing'>, method?: string) => !!work.closing || !!method?.startsWith('finance');

export function workIsSellable(work: Work, book: PriceBook, totals: Totals, method?: string) {
  const byId = new Map(book.items.map(i => [i.id, i]));
  const lines = work.lines.flatMap(l => { const b = byId.get(l.itemId); const item = b && withOverride(b, l); return item ? [{ item, qty: l.qty ?? defaultQty(item, totals) }] : []; });
  const q = quote(lines, work.discountPct, { military: work.military, noDown: noDownNeeded(work, method) });
  const dp = downPayment(work.closing ? 0 : q.total, work.closing ? {} : work.down, q.requiredDown);
  if (work.closing) Object.assign(dp, { balance: q.total, pct: 0, amount: 0 });
  const problems: string[] = [];
  if (!lines.length) problems.push('Add at least one item.');
  problems.push(...zeroQtyProblems(lines));
  if (q.discountStatus === 'needs_approval' && !work.approver) problems.push(`Choose who approved the ${q.discountPct}% discount.`);
  if (dp.belowRequired) problems.push(`Down payment is below the required ${q.requiredDownPct}% (${q.requiredDown.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}). Set it under Down payment below, or pick financing for the whole job.`);
  if (lines.some(l => isEncapsulation(l.item.name)) && !(work.ventCount && work.ventCount > 0)) problems.push('Count the crawl space vents for the encapsulation.');
  if (!book.realEstate && lines.some(l => realEstateOnlyBarrier(l.item.name)))
    problems.push('Homeowner jobs need a vapor barrier with taped seams. Change it on the Work step, or tick "Real estate repairs" there if this is a real estate job.');
  if (work.lines.some(l => byId.get(l.itemId)?.unit === 'hour' && !(l.note ?? '').trim())) problems.push('Describe each hourly work line.');
  if (work.lines.some(l => isCustomItem(byId.get(l.itemId)) && !(l.note ?? '').trim())) problems.push('Describe each custom item.');
  if (work.lines.some(l => isCustomItem(byId.get(l.itemId)) && !(l.customPrice && l.customPrice > 0))) problems.push('Type a price for each custom item.');
  if (work.lines.some(l => needsPermit(byId.get(l.itemId)?.name ?? '', l.variant)) && !lines.some(l => isPermitItem(l.item.name)))
    problems.push('Piers, beams and strong posts need the Pull Permit line.');
  if (lines.some(l => l.item.name === TOP_DOWN_SUBFLOOR) && !work.topDownAck) problems.push('Confirm demo, dumpster, and flooring notice for the top-down subfloor.');
  return { quote: q, down: dp, problems };
}

/** Quantity box that can be cleared while typing (e.g. delete the 1, type 3). Empty on leaving = follow the drawing. */
function QtyInput({ value, onChange }: { value: number; onChange: (qty: number | null) => void }) {
  const [text, setText] = useState<string | null>(null); // non-null while the rep is typing
  return (
    <input inputMode="decimal" value={text ?? String(value)}
      onFocus={e => { setText(String(value)); e.target.select(); }}
      onChange={e => {
        const t = e.target.value.replace(/[^0-9.]/g, '');
        setText(t);
        const n = Number(t);
        if (t !== '' && Number.isFinite(n) && n > 0) onChange(n);
      }}
      onBlur={() => { if (text === '' || !(Number(text) > 0)) onChange(null); setText(null); }} />
  );
}

/** Ongoing service price the rep can change freely (blank = price book). Shows the book price when changed. */
function PriceInput({ value, book, onChange }: { value: number | null | undefined; book: number; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  return (
    <>
      <input inputMode="decimal" style={{ width: 80 }} placeholder={String(book)} value={text}
        onChange={e => { setText(e.target.value); const t = e.target.value.trim(), n = Number(t); onChange(t === '' || !Number.isFinite(n) || n < 0 ? null : n); }} />
      {value != null && value !== book && <span className="muted"> (book {$(book)})</span>}
    </>
  );
}
