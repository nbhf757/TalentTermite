import { useEffect, useState } from 'react';
import { OTHER_UNITS, addRow, bump, hasPlan, loadVisitMaterials, saveVisitMaterials, setQty, sheetItems, startRows, summary,
  type Logged, type Row, type VisitMaterials } from '../lib/crewMaterials';

const fmtQ = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0$/, ''));
const shortName = (n: string) => n.split(',')[0];

/**
 * "Materials used" on the crew lead's job card (Nathan 2026-12-15). Closed: one button (or what was logged). Open: the job's
 * own work items with their planned materials already counted, so most jobs are one tap ("Used what's planned"); +/- to fix a
 * count, "+ Add" under an item for anything else. Never shows dollars.
 */
export default function CrewMaterials({ appointmentId, logged, onSaved, preview }: {
  appointmentId: string; logged?: number; onSaved?: (items: number) => void; preview?: VisitMaterials;
}) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<VisitMaterials | null>(preview ?? null);
  const [rows, setRows] = useState<Row[]>(preview ? startRows(preview) : []);
  const [touched, setTouched] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Logged[] | null>(null);

  useEffect(() => {
    if (!open || d || preview) return;
    loadVisitMaterials(appointmentId).then(x => { setD(x); setRows(startRows(x)); }).catch(e => setErr((e as Error).message));
  }, [open, d, preview, appointmentId]);

  const save = async (rs: Row[]) => {
    setBusy(true); setErr('');
    try {
      if (!preview) await saveVisitMaterials(appointmentId, rs);
      const kept = rs.filter(r => r.qty > 0);
      setDone(kept.map(r => ({ for_item: r.item, id: r.id, name: r.name, unit: r.unit, qty: r.qty })));
      if (d) setD({ ...d, logged: kept.map(r => ({ for_item: r.item, id: r.id, name: r.name, unit: r.unit, qty: r.qty })) });
      setTouched(false); setOpen(false); onSaved?.(kept.length);
    } catch (e) {
      setErr(navigator.onLine ? `Not saved: ${(e as Error).message}` : "You're offline. Tap save again when you have signal.");
    } finally { setBusy(false); }
  };

  const isLogged = done != null || (logged != null) || (d?.logged.length ?? 0) > 0;
  if (!open) return (
    <div className={`cm-closed${isLogged ? ' ok' : ''}`}>
      {isLogged ? <>
        <span>🧱 <b>Materials logged</b>{done ? ` · ${summary(done)}` : logged != null ? ` · ${logged ? `${logged} item${logged === 1 ? '' : 's'}` : 'nothing used'}` : ''}</span>
        <button className="link small" onClick={() => setOpen(true)}>Change</button>
      </> : <button className="cm-open" onClick={() => setOpen(true)}>🧱 Log materials used</button>}
    </div>
  );

  if (!d) return <div className="cm-sheet"><p className="small muted">{err || 'Loading the job’s materials…'}</p></div>;
  const items = sheetItems(d, rows);
  const fresh = d.logged.length === 0 && !touched;
  const plan = hasPlan(d);
  const counted = rows.filter(r => r.qty > 0).length;
  const edit = (rs: Row[]) => { setRows(rs); setTouched(true); };

  return (
    <div className="cm-sheet">
      <div className="row-between"><b>🧱 Materials used</b><button className="link small" onClick={() => { setOpen(false); setAdding(null); }}>Close</button></div>
      <div className="small muted">{plan ? 'Counts start at what the job planned. Fix any that were different.' : 'Nothing planned for this job. Add what you used.'}
        {d.other_days.length > 0 && ' Earlier days of this job are already taken off.'}</div>
      {err && <p className="warn-text small">{err}</p>}

      {items.map(item => {
        const rs = rows.filter(r => r.item === item);
        return (
          <div key={item} className="cm-item">
            <div className="cm-item-name">{item}</div>
            {rs.map(r => (
              <div key={r.key} className={`cm-row${r.qty > 0 ? '' : ' zero'}`}>
                <span className="cm-mat">{shortName(r.name)}<span className="small muted"> · {r.unit}{r.planned != null ? ` · plan ${fmtQ(r.planned)}` : ''}</span></span>
                <span className="cm-step">
                  <button aria-label={`One less ${r.name}`} onClick={() => edit(bump(rows, r.key, -1))}>−</button>
                  <input inputMode="decimal" value={fmtQ(r.qty)} aria-label={`${r.name} used`}
                    onChange={e => edit(setQty(rows, r.key, parseFloat(e.target.value || '0')))} onFocus={e => e.target.select()} />
                  <button aria-label={`One more ${r.name}`} onClick={() => edit(bump(rows, r.key, 1))}>+</button>
                </span>
              </div>))}
            {adding === item
              ? <AddMaterial d={d} onAdd={m => { edit(addRow(rows, item, m, m.qty)); setAdding(null); }} onCancel={() => setAdding(null)} />
              : <button className="link small cm-add" onClick={() => setAdding(item)}>+ Add material</button>}
          </div>
        );
      })}

      <div className="cm-save">
        <button className="primary cm-go" disabled={busy || (!plan && counted === 0 && fresh)} onClick={() => save(rows)}>
          {busy ? 'Saving…' : fresh && plan ? '✓ Used what’s planned' : `Save ${counted} material${counted === 1 ? '' : 's'}`}</button>
        <button className="link small" disabled={busy} onClick={() => save([])}>Nothing used today</button>
      </div>
    </div>
  );
}

function AddMaterial({ d, onAdd, onCancel }: { d: VisitMaterials; onAdd: (m: { id: string | null; name: string; unit: string; qty: number }) => void; onCancel: () => void }) {
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('each');
  const [qty, setQ] = useState('1');
  const other = pick === 'other';
  const m = d.catalog.find(c => c.id === pick);
  const q = parseFloat(qty);
  const ok = q > 0 && (m || (other && name.trim()));
  return (
    <div className="cm-add-box">
      <select value={pick} onChange={e => setPick(e.target.value)} aria-label="Material">
        <option value="">Pick a material…</option>
        {d.catalog.map(c => <option key={c.id} value={c.id}>{shortName(c.name)} ({c.unit})</option>)}
        <option value="other">Something else…</option>
      </select>
      {other && <div className="cm-other">
        <input placeholder="What was it? (e.g. concrete block)" value={name} onChange={e => setName(e.target.value)} />
        <select value={unit} onChange={e => setUnit(e.target.value)} aria-label="Unit">{OTHER_UNITS.map(u => <option key={u}>{u}</option>)}</select>
      </div>}
      <div className="row-between">
        <label className="small">How many <input className="cm-qty" inputMode="decimal" value={qty} onChange={e => setQ(e.target.value)} onFocus={e => e.target.select()} /></label>
        <span>
          <button className="link small" onClick={onCancel}>Cancel</button>{' '}
          <button className="primary small" disabled={!ok} onClick={() => ok && onAdd(m ? { id: m.id, name: m.name, unit: m.unit, qty: q } : { id: null, name, unit, qty: q })}>Add</button>
        </span>
      </div>
    </div>
  );
}
