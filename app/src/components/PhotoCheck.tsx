// Photos draft the inspection (Nathan 2026-12-24): the button and drafted answers on the Inspection step, and the
// "photos and form disagree" list on the Proposal step. See lib/photoInspection.ts.
import { useState } from 'react';
import type { Conflict, CheckState, DraftAnswer, PhotoCheck, Shot } from '../lib/photoInspection';
import { LOOK_TITLE, visitAge, visitDay } from '../lib/photoInspection';

export function Shots({ shots }: { shots: Shot[] }) {
  const [big, setBig] = useState<Shot | null>(null);
  return (<>
    <span className="pc-shots">
      {shots.map((s, i) => <button key={s.id} type="button" aria-label={`Open photo ${i + 1}`} onClick={() => setBig(s)}><img src={s.thumb} alt="" loading="lazy" /></button>)}
    </span>
    {big && <button type="button" className="pc-big" aria-label="Close photo" onClick={() => setBig(null)}><img src={big.web} alt="CompanyCam photo, larger" /></button>}
  </>);
}

/** Top of the Inspection step. */
export function PhotoDraftBar({ check, state, canRead, onRead }: { check?: PhotoCheck; state: CheckState; canRead: boolean; onRead: () => void }) {
  const reading = state.status === 'reading';
  const age = check ? visitAge(check.day) : 0;
  return (
    <div className="pc-bar">
      <div className="pc-row">
        <div><strong>Draft from photos</strong>
          <div className="small muted">{check
            ? `Read ${check.read}${check.taken > check.read ? ` of ${check.taken}` : ''} CompanyCam photo${check.read === 1 ? '' : 's'} from ${visitDay(check.day)} (${check.project.name}).`
            : 'Reads this home\'s CompanyCam photos from your latest visit and suggests answers. You confirm each one.'}</div>
        </div>
        <button type="button" disabled={reading || !canRead} onClick={onRead}>{reading ? 'Reading photos…' : check ? 'Read again' : 'Read photos'}</button>
      </div>
      {!canRead && <p className="small muted">Add the address on the Customer step first.</p>}
      {reading && <p className="small muted">This can take a minute or two. Keep working; the suggestions show up here.</p>}
      {state.status === 'error' && <p className="small warn-text">{state.note}</p>}
      {check && age > 7 && <p className="small warn-text">These photos are {age} days old. If you were there more recently, check that your photos uploaded, then tap Read again.</p>}
      {check && check.meters.length > 0 && <div className="pc-line"><span><strong>Meter photos:</strong> {check.meters.map(m => `${m.value}%`).join(', ')}. Type each one where you took it.</span><Shots shots={check.meters.map(m => m.photo)} /></div>}
      {check?.look.map((l, i) => <div key={i} className="pc-line"><span><strong>{LOOK_TITLE[l.kind] ?? LOOK_TITLE.other}:</strong> {l.what}</span><Shots shots={l.photos} /></div>)}
      {check && <p className="small muted">Photos don't answer termites, smell, ventilation or anything you didn't photograph. Those are yours.</p>}
    </div>
  );
}

/** Under one question: what the photos suggest. */
export function PhotoDraft({ d, value, onUse }: { d: DraftAnswer; value?: string; onUse: () => void }) {
  const same = value === d.value;
  return (
    <div className={`pc-draft${same ? ' same' : value ? ' differs' : ''}`}>
      <span className="small"><strong>Photos: {d.value}{d.sure ? '' : ' (not sure)'}{same ? ' ✓' : ''}</strong> {d.why}</span>
      <Shots shots={d.photos} />
      {!same && <button type="button" className="opt" onClick={onUse}>Use {d.value}</button>}
    </div>
  );
}

/** Rep only, above the proposal: fix or confirm each one before it can be emailed or signed. */
export function PhotoConflicts({ list, onFix, onOk }: { list: Conflict[]; onFix: () => void; onOk: (id: string) => void }) {
  if (!list.length) return null;
  return (
    <section className="card pc-warn" role="alert">
      <h3>Before you send: {list.length} thing{list.length === 1 ? '' : 's'} to check</h3>
      <p className="small">Your photos show something the form doesn't. Fix the inspection and the work, or confirm your answer. The customer's copy doesn't include this box.</p>
      {list.map(c => (
        <div key={c.id} className="pc-conflict">
          <div><strong>{c.title}</strong>{c.why && <div className="small">{c.why}</div>}<div className="small muted">{c.onForm ? `Your form: ${c.form}` : 'The form has no question for this. Add it to the notes or the work if the customer should know.'}</div></div>
          <Shots shots={c.shots} />
          <div className="pc-acts"><button type="button" className={c.onForm ? 'primary' : ''} onClick={onFix}>Go to the inspection</button><button type="button" onClick={() => onOk(c.id)}>{c.onForm ? 'My answer is right' : 'I\'ve looked at this'}</button></div>
        </div>
      ))}
    </section>
  );
}
