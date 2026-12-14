import { hasAnything, type JobMats } from '../lib/boardMaterials';

/** One job's materials, for the job detail sheet. */
export default function JobMaterialsBlock({ j }: { j: JobMats | null | undefined }) {
  if (j === undefined) return <div className="js-sec"><div className="js-label">Materials</div><p className="small muted">Loading…</p></div>;
  if (!j || !hasAnything(j)) return null;
  return (
    <div className="js-sec">
      <div className="js-label">Materials</div>
      {j.rows.length > 0 ? (
        <table className="mat-table small">
          <thead><tr><th>Buy</th><th>Material</th><th>For</th></tr></thead>
          <tbody>
            {j.rows.map(m => (
              <tr key={`${m.material}|${m.unit}`}>
                <td className="nowrap"><strong>{Math.ceil(Math.round(m.need * 1e4) / 1e4)}</strong> {m.unit}{m.draft ? ' *' : ''}</td>
                <td>{m.material}</td>
                <td className="muted">{m.for_items.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="small muted">Nothing we can count yet.</p>}
      {j.unsized.length > 0 && <p className="small warn-text">Measure first (no size in FieldRoutes): {j.unsized.join(', ')}</p>}
      {j.no_recipe.length > 0 && <p className="small muted">No materials set up for: {j.no_recipe.join(', ')}</p>}
      {j.rows.some(m => m.draft) && <p className="small muted">* DRAFT recipe: check the quantity before ordering.</p>}
    </div>
  );
}
