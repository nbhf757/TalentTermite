import { useEffect, useState } from 'react';
import { loadOwners, saveOwner, type StepOwner } from '../lib/prep';

type Data = { steps: StepOwner[]; staff: { id: string; full_name: string }[] };

/** Managers and admins pick who in the office owns each prep step, all at once or one by one. */
export default function PrepOwners({ onSaved, initial }: { onSaved: () => void; initial?: Data }) {
  const [d, setD] = useState<Data | null>(initial ?? null);
  const [err, setErr] = useState('');
  const load = () => loadOwners().then(setD).catch(e => setErr((e as Error).message));
  useEffect(() => { if (!initial) load(); }, [initial]);
  const save = async (steps: string[], id: string) => {
    setErr('');
    try { await saveOwner(steps, id || null); await load(); onSaved(); } catch (e) { setErr(`Not saved: ${(e as Error).message}`); }
  };
  if (!d) return err ? <p className="warn small">{err}</p> : null;
  const unset = d.steps.filter(s => !s.owner_id).length;
  const same = d.steps.every(s => s.owner_id === d.steps[0]?.owner_id) ? d.steps[0]?.owner_id ?? '' : 'mixed';
  const people = d.staff.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>);
  return (
    <details className="prep-owners">
      <summary>Who owns the prep steps{unset > 0 && <span className="warn-text"> · {unset === d.steps.length ? 'nobody picked yet' : `${unset} with no owner`}</span>}</summary>
      {err && <p className="warn small">{err}</p>}
      <label><strong>All steps</strong>
        <select value={same} onChange={e => save(d.steps.map(s => s.step), e.target.value)}>
          {same === 'mixed' && <option value="mixed" disabled>Different people</option>}<option value="">Not set</option>{people}
        </select></label>
      {d.steps.map(s => (
        <label key={s.step}>{s.label}
          <select value={s.owner_id ?? ''} onChange={e => save([s.step], e.target.value)}><option value="">Not set</option>{people}</select></label>
      ))}
    </details>
  );
}
