import { useCallback, useEffect, useState } from 'react';
import { DATE_STEPS, loadPrep, savePrep, type PrepStep } from '../lib/prep';

const when = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });

/** The prep checklist in the job sheet (Nathan 2026-12-24). Shows nothing for jobs that are done, unless a closing date is due. */
export default function PrepSteps({ subscriptionId, initial }: { subscriptionId: string; initial?: PrepStep[] }) {
  const [rows, setRows] = useState<PrepStep[] | null>(initial ?? null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => loadPrep(subscriptionId).then(setRows).catch(e => setErr((e as Error).message)), [subscriptionId]);
  useEffect(() => { if (!initial) load(); }, [initial, load]);

  const save = async (s: PrepStep, v: Partial<Pick<PrepStep, 'status' | 'note' | 'on_date'>>) => {
    setBusy(true); setErr('');
    // FieldRoutes keeps deciding a step it filled in, so a note on it must not lock it as done.
    try { await savePrep(subscriptionId, s.step, { status: s.auto ? 'todo' : s.status, note: s.note, on_date: s.on_date, ...v }); await load(); }
    catch (e) { setErr(`Not saved: ${(e as Error).message}`); }
    setBusy(false);
  };

  if (err && !rows) return <p className="warn small">Prep steps did not load: {err}</p>;
  if (!rows?.length) return null;
  const need = rows.filter(r => r.applies), other = rows.filter(r => !r.applies);
  return (
    <div className="js-sec">
      <div className="js-label">Prep steps</div>
      {err && <p className="warn small">{err}</p>}
      {need.length === 0 && <p className="small muted">This job needs no prep. Add a step if it does.</p>}
      {need.map(s => {
        const isDate = DATE_STEPS.includes(s.step), done = s.status === 'done';
        return (
          <div key={s.step} className={`prep-row${done ? ' done' : ''}`}>
            {isDate
              ? <label className="prep-main"><span className="prep-name">{s.label}</span>
                  <input type="date" aria-label={s.label} disabled={busy} value={s.on_date ?? ''} onChange={e => save(s, { on_date: e.target.value || null, status: e.target.value ? 'done' : 'todo' })} /></label>
              : <label className="prep-main"><input type="checkbox" disabled={busy || !!s.auto} checked={done} onChange={() => save(s, { status: done ? 'todo' : 'done' })} />
                  <span className="prep-name">{s.label}</span></label>}
            <button className="prep-na" disabled={busy} onClick={() => save(s, { status: 'na' })}>Not needed</button>
            <input className="prep-note" aria-label={`${s.label} note`} placeholder="Note" key={s.note ?? ''} defaultValue={s.note ?? ''} disabled={busy}
              onBlur={e => { if (e.target.value.trim() !== (s.note ?? '')) save(s, { note: e.target.value }); }} />
            <div className="small muted prep-by">
              {s.owner_name ? `Owner: ${s.owner_name}` : 'No owner yet'}
              {s.auto ? ` · ${s.auto}` : s.updated_by_name && s.updated_at ? ` · ${s.updated_by_name}, ${when(s.updated_at)}` : ''}
            </div>
          </div>
        );
      })}
      {other.length > 0 && (
        <div className="prep-add small"><span className="muted">Add:</span>
          {other.map(s => <button key={s.step} className="chip" disabled={busy} onClick={() => save(s, { status: s.on_date ? 'done' : 'todo' })}>+ {s.label}</button>)}
        </div>
      )}
    </div>
  );
}
