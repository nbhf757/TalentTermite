import { useEffect, useState } from 'react';
import {
  closeoutProblems, loadCloseout, loadCloseoutJobs, loadRoster, saveCloseout, totalHours,
  type Closeout, type CloseoutJob,
} from '../lib/closeout';

/** Crew lead's end-of-job form. Pick a sold job, record who worked, hours, materials used, extra work, rework. */
export default function CloseoutScreen({ onClose }: { onClose?: () => void }) {
  const [jobs, setJobs] = useState<CloseoutJob[] | null>(null);
  const [roster, setRoster] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [job, setJob] = useState<CloseoutJob | null>(null);
  const [c, setC] = useState<Closeout | null>(null);
  const [wasSaved, setWasSaved] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const loadList = () => { setErr(''); loadCloseoutJobs().then(setJobs).catch(e => setErr((e as Error).message)); };
  useEffect(() => { loadList(); loadRoster().then(setRoster).catch(() => {}); }, []);

  const pick = async (j: CloseoutJob) => {
    setMsg(''); setJob(j); setC(null);
    try { const r = await loadCloseout(j.proposal_id); setC(r.c); setWasSaved(r.saved); }
    catch (e) { setErr((e as Error).message); setJob(null); }
  };
  const up = (patch: Partial<Closeout>) => setC(x => (x ? { ...x, ...patch } : x));

  const save = async () => {
    if (!c || !job) return;
    const p = closeoutProblems(c);
    if (p.length) { setMsg(p.join(' ')); return; }
    setBusy(true); setMsg('');
    try { await saveCloseout(job.proposal_id, c); setMsg(''); setJob(null); setC(null); loadList(); }
    catch (e) { setMsg(navigator.onLine ? `Not saved: ${(e as Error).message}` : "You're offline. Keep this screen open and tap Save when you have signal."); }
    setBusy(false);
  };

  if (job && c) {
    const unused = roster.filter(n => !c.workers.some(w => w.name.trim().toLowerCase() === n.toLowerCase()));
    return (
      <div className="screen">
        <div className="row-between">
          <h2>Close out #{job.number}</h2>
          <button onClick={() => { if (confirm('Leave without saving?')) { setJob(null); setC(null); } }}>Back</button>
        </div>
        <p className="small"><strong>{job.customer}</strong> · {job.address}</p>
        {job.scope && <p className="small muted">Sold: {job.scope}</p>}

        <section className="card">
          <h3>Who worked</h3>
          <p className="muted small">Everyone on site, including you, with their total hours on this job across all days.</p>
          {c.workers.map((w, i) => (
            <div key={i} className="labor-row" style={{ borderTop: 0, marginTop: 0 }}>
              <label>Name<input className="note" list="crew-roster" value={w.name} onChange={e => up({ workers: c.workers.map((x, k) => k === i ? { ...x, name: e.target.value } : x) })} /></label>
              <label>Hours<input inputMode="decimal" value={w.hours} onChange={e => up({ workers: c.workers.map((x, k) => k === i ? { ...x, hours: e.target.value } : x) })} /></label>
              {c.workers.length > 1 && <button className="link" onClick={() => up({ workers: c.workers.filter((_, k) => k !== i) })}>Remove</button>}
            </div>
          ))}
          <datalist id="crew-roster">{roster.map(n => <option key={n} value={n} />)}</datalist>
          <div className="chips">
            {unused.map(n => <button key={n} className="chip" onClick={() => up({ workers: [...c.workers.filter(w => w.name.trim()), { name: n, hours: '' }] })}>+ {n}</button>)}
            <button className="chip" onClick={() => up({ workers: [...c.workers, { name: '', hours: '' }] })}>+ Someone else</button>
          </div>
          <div className="labor-row" style={{ borderTop: 0 }}>
            <label>Days on site<input inputMode="decimal" value={c.days_on_site} onChange={e => up({ days_on_site: e.target.value })} /></label>
            <span className="small muted">Total {totalHours(c)} person-hours</span>
          </div>
        </section>

        <section className="card">
          <h3>Materials used</h3>
          <p className="muted small">Filled in from the materials list. Change any amount to what you actually used, and add anything extra.</p>
          {c.materials.length === 0 && <p className="small muted">No planned materials for this job.</p>}
          {c.materials.map((m, i) => (
            <div key={i} className="labor-row" style={{ borderTop: 0, marginTop: 0 }}>
              {m.material_id
                ? <span className="small" style={{ flex: '1 1 200px' }}>{m.name}{m.planned != null && <span className="muted"> (planned {m.planned} {m.unit})</span>}</span>
                : <label style={{ flex: '1 1 200px' }}>Material<input style={{ width: '100%' }} value={m.name} onChange={e => up({ materials: c.materials.map((x, k) => k === i ? { ...x, name: e.target.value } : x) })} /></label>}
              <label>Used ({m.unit || 'qty'})<input inputMode="decimal" value={m.qty} onChange={e => up({ materials: c.materials.map((x, k) => k === i ? { ...x, qty: e.target.value } : x) })} /></label>
              {!m.material_id && <label>Unit<input value={m.unit} onChange={e => up({ materials: c.materials.map((x, k) => k === i ? { ...x, unit: e.target.value } : x) })} /></label>}
            </div>
          ))}
          <button onClick={() => up({ materials: [...c.materials, { material_id: null, name: '', unit: 'each', planned: null, qty: '' }] })}>Add a material</button>
          <label className="block">Dehumidifier model installed (if any)<input value={c.dehumidifier_model} placeholder="e.g. Aprilaire E070" onChange={e => up({ dehumidifier_model: e.target.value })} /></label>
        </section>

        <section className="card">
          <h3>Anything different from the proposal?</h3>
          <label className="block">Extra work done<textarea rows={3} value={c.extra_work} placeholder="What was added on site, and whether the customer agreed to pay for it" onChange={e => up({ extra_work: e.target.value })} /></label>
          <label className="block">Hours that extra work took (already in the hours above)<input inputMode="decimal" value={c.extra_hours} onChange={e => up({ extra_hours: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={c.rework} onChange={e => up({ rework: e.target.checked })} /> This was a return trip to fix or redo earlier work</label>
          {c.rework && <>
            <label className="block">Original proposal # (if you know it)<input inputMode="numeric" value={c.rework_of_number} onChange={e => up({ rework_of_number: e.target.value })} /></label>
            <label className="block">What was being fixed<textarea rows={2} value={c.rework_reason} onChange={e => up({ rework_reason: e.target.value })} /></label>
          </>}
          <label className="block">Notes for the office<textarea rows={2} value={c.notes} onChange={e => up({ notes: e.target.value })} /></label>
        </section>

        <div className="save-bar">
          {msg && <span className="small warn-text">{msg}</span>}
          <button className="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : wasSaved ? 'Save changes' : 'Close out job'}</button>
        </div>
      </div>
    );
  }

  const open = (jobs ?? []).filter(j => !j.closed), done = (jobs ?? []).filter(j => j.closed);
  return (
    <div className="screen">
      <div className="row-between">
        <h2>Close out a job</h2>
        {onClose && <button onClick={onClose}>Back</button>}
      </div>
      {err && <p className="warn small">{navigator.onLine ? err : "You're offline. Jobs load when you have signal."}</p>}
      {!jobs && !err && <p className="muted">Loading…</p>}
      {jobs && <p className="small muted">Fill this out when the crew finishes a job. Takes about 2 minutes.</p>}
      {jobs && open.length === 0 && <p className="muted">No sold jobs waiting to be closed out.</p>}
      {[...open, ...(showDone ? done : [])].map(j => (
        <section key={j.proposal_id} className="card open-row" onClick={() => pick(j)} style={{ cursor: 'pointer' }}>
          <div className="row-between"><strong>#{j.number} {j.customer}</strong>{j.closed && <span className="small muted">Closed out</span>}</div>
          <div className="small muted">{j.address}</div>
          {j.scope && <div className="small">{j.scope}</div>}
        </section>
      ))}
      {done.length > 0 && <button className="link" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'} {done.length} already closed out</button>}
    </div>
  );
}
