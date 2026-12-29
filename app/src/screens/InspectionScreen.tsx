import { useState } from 'react';
import { isNegative, notesMissing, optionsFor, progress, sectionSkipped, skipSection, SECTIONS, isAnswered, type Answers, type Point } from '../lib/inspection';
import { takeAnswer, type CheckState, type DraftAnswer, type PhotoCheck } from '../lib/photoInspection';
import { PhotoDraft, PhotoDraftBar } from '../components/PhotoCheck';

function PointRow({ p, answers, set, draft, onUse }: { p: Point; answers: Answers; set: (k: string, v: string, note?: string) => void; draft?: DraftAnswer; onUse: (d: DraftAnswer) => void }) {
  const a = answers[p.key];
  const opts = optionsFor(p);
  const [showNote, setShowNote] = useState(!!a?.note);
  const negative = isNegative(p.key, a);
  const needNote = negative && !(a?.note ?? '').trim();
  return (
    <div className={`point${isAnswered(p, a) ? ' done' : ''}${negative ? ' negative' : ''}`}>
      <div className="point-label">{p.label}</div>
      <div className="point-answer">
        {opts ? opts.map(o => (
          <button key={o} className={a?.value === o ? 'opt active' : 'opt'} onClick={() => set(p.key, o, a?.note)}>{o}</button>
        )) : (
          <>
            <input inputMode="decimal" placeholder={p.type === 'inches' ? 'inches' : '%'} value={a?.value === 'N/A' ? '' : a?.value ?? ''}
              onChange={e => set(p.key, e.target.value, a?.note)} />
            {p.type === 'percent_or_na' && (
              <button className={a?.value === 'N/A' ? 'opt active' : 'opt'} onClick={() => set(p.key, 'N/A', a?.note)}>N/A</button>
            )}
          </>
        )}
        {!negative && <button className="opt note-btn" onClick={() => setShowNote(!showNote)} title="Add note">✎</button>}
      </div>
      {draft && <PhotoDraft d={draft} value={a?.value} onUse={() => onUse(draft)} />}
      {(showNote || negative) && (
        <textarea rows={negative ? 2 : 1} className={`point-note${needNote ? ' required' : ''}`} aria-required={negative}
          placeholder={negative ? 'Required: what you found, where, and how bad' : 'Note'}
          value={a?.note ?? ''} onChange={e => set(p.key, a?.value ?? '', e.target.value)} />
      )}
    </div>
  );
}

export default function InspectionScreen({ answers, onChange, comments, onComments, photoDraft }: {
  answers: Answers; onChange: (a: Answers) => void; comments: string; onComments: (c: string) => void;
  photoDraft?: { check?: PhotoCheck; state: CheckState; canRead: boolean; onRead: () => void }; // not on WDIs
}) {
  const prog = progress(answers);
  const set = (k: string, value: string, note?: string) => onChange({ ...answers, [k]: { value, note } });
  const missing = notesMissing(answers);
  return (
    <div className="screen">
      <h2>27-point inspection</h2>
      <p className="small muted">Take five wood moisture readings in the crawl space: front right, front left, rear right, rear left, and center.</p>
      <p className={prog.complete ? '' : 'warn'}>{prog.done} of {prog.total} points answered</p>
      {missing.length > 0 && <p className="small warn-text">{missing.length} finding{missing.length === 1 ? ' needs a note' : 's need notes'} (marked in orange).</p>}
      {photoDraft && <PhotoDraftBar {...photoDraft} />}
      {SECTIONS.map(s => {
        // Crawl-only inspection (Nathan 2026-12-14, any section Tyler 2026-12-15): skip a section that wasn't inspected.
        const skip = sectionSkipped(answers, s.key);
        const what = s.title.replace(/^\s*\d+[.)]?\s*/, '');
        return (
          <section key={s.key} className="insp-section">
            <h3>{s.title}</h3>
            <label className="check skip-attic">
              <input type="checkbox" checked={skip} onChange={e => onChange(skipSection(answers, s.key, e.target.checked))} />
              Not inspected (skip these {s.points.length} points)
            </label>
            {skip ? <p className="small muted">{what} skipped. These points are marked Not inspected and nothing from this section goes on the proposal as a finding.</p>
              : s.points.map(p => <PointRow key={p.key} p={p} answers={answers} set={set}
                draft={photoDraft?.check?.answers.find(d => d.key === p.key)} onUse={d => onChange(takeAnswer(answers, d))} />)}
          </section>
        );
      })}
      <label className="block"><strong>Inspector's notes</strong> (optional, shown on the proposal under "Inspector's Notes")
        <textarea rows={6} value={comments} onChange={e => onComments(e.target.value)} placeholder="In your own words: what you saw, what worries you, what you'd tell the homeowner" />
      </label>
    </div>
  );
}
