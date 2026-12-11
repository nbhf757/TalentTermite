// What goes on the customer's copy besides the work (Nathan 2026-12-11): educational material and past-work photos.
// Picked on the Work tab (proposals) or the Report step (WDI), never on the Proposal tab, which the rep turns around
// to show the homeowner and should look clean.
import { suggestedEducation, useEducation } from '../lib/education';
import { itemOptions, type Photo } from '../lib/pastWork';
import { ItemPhotoPick } from './PastWork';

export type ExtraItem = { key: string; name: string };

export default function ProposalExtras({ items, photos, education, onEducation, picks, onPicks, what = 'proposal' }: {
  items: ExtraItem[]; photos: Photo[];
  education: string[] | undefined; onEducation: (ids: string[]) => void;
  picks: Record<string, string[]> | undefined; onPicks: (p: Record<string, string[]>) => void;
  what?: string;
}) {
  const edu = useEducation();
  const suggested = suggestedEducation(edu, items.map(i => i.name));
  const on = new Set(education ?? []);
  const withPhotos = photos.length ? items.map(i => ({ i, o: itemOptions(photos, i.name) })).filter(x => x.o) : [];
  if (!edu.length && !withPhotos.length) return null;
  const toggle = (id: string) => onEducation(on.has(id) ? [...on].filter(x => x !== id) : [...on, id]);
  return (
    <section className="card extras">
      <h3>Add to the {what}</h3>
      {withPhotos.length > 0 && (<>
        <p className="small"><strong>Photos from past jobs.</strong> <span className="muted">Optional: tap "Add photos" under an item and pick up to 4. They go next to that item.</span></p>
        <ul className="extras-items">
          {withPhotos.map(({ i, o }) => (
            <li key={i.key}><span className="small">{i.name}</span>
              <ItemPhotoPick options={o!.photos} picked={picks?.[i.key] ?? []} editable onChange={x => onPicks({ ...(picks ?? {}), [i.key]: x })} /></li>
          ))}
        </ul>
      </>)}
      {edu.length > 0 && (<>
        <p className="small"><strong>Educational material.</strong> <span className="muted">Tick what to attach at the end. Suggested ones go with this work.</span></p>
        {[...edu].sort((a, b) => Number(suggested.has(b.id)) - Number(suggested.has(a.id))).map(e => (
          <label key={e.id} className="check">
            <input type="checkbox" checked={on.has(e.id)} onChange={() => toggle(e.id)} />
            <span><strong>{e.title}</strong>{e.source ? ` (${e.source})` : ''}{suggested.has(e.id) && <span className="draft-tag">Suggested</span>}</span>
          </label>
        ))}
      </>)}
    </section>
  );
}
