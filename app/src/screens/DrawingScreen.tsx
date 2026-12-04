import { useMemo, useRef, useState, type Dispatch, type MouseEvent, type SetStateAction } from 'react';
import {
  computeSection, countsExterior, exteriorLf, fitBox, needsOverrideReview, placedVertices, totals,
  type AreaType, type Point, type Section, type Wall,
} from '../lib/footprint';
import { isLineKind, kindInfo, MARK_KINDS, numberedMarks, type Mark, type MarkKind } from '../lib/crewMarks';
import DragDraw from '../components/DragDraw';
import SketchImport from '../components/SketchImport';
import { extraToWalls, type SketchExtra } from '../lib/sketchImport';

const DIRS: { label: string; deg: number }[] = [
  { label: '→', deg: 0 }, { label: '↓', deg: 90 }, { label: '←', deg: 180 }, { label: '↑', deg: 270 },
];
const AREA_TYPES: AreaType[] = ['crawlspace', 'basement', 'slab', 'attic', 'porch', 'other'];

export const newSection = (n: number): Section => ({
  id: crypto.randomUUID(), label: n === 1 ? 'Main house' : `Section ${n}`,
  areaType: 'crawlspace', includeInTotals: true, walls: [],
});

/** Every section on one drawing. The one being edited is drawn normally; the others are lighter, and
 *  garages/porches/stoops get their own color so they read as "not the crawl space". */
function PlanSvg({ sections, activeId, onTap, pending = [] }: { sections: Section[]; activeId: string; onTap?: (p: Point) => void; pending?: Point[] }) {
  const ref = useRef<SVGSVGElement>(null);
  const active = sections.find(s => s.id === activeId)!;
  const all = sections.filter(s => s.walls.length);
  if (active.walls.length < 1 && all.length === 0) return <div className="svg-empty">Add the first wall to start the drawing.</div>;
  const placed = all.map(s => ({ s, pts: placedVertices(s) }));
  const marks = numberedMarks(sections);
  const box = fitBox([...placed.flatMap(p => p.pts), ...placedVertices({ walls: [], origin: active.origin }), ...marks.flatMap(m => m.pts), ...pending]);
  const fs = box.span / 22, sw = box.span / 150;
  const order = [...placed.filter(p => p.s.id !== activeId), ...placed.filter(p => p.s.id === activeId)];
  const tap = (e: MouseEvent<SVGSVGElement>) => {
    const svg = ref.current, m = svg?.getScreenCTM();
    if (!svg || !m || !onTap) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    onTap({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  };
  return (
    <svg ref={ref} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} className={`footprint${onTap ? ' marking' : ''}`} role="img" aria-label="Foundation footprint" onClick={onTap ? tap : undefined}>
      {order.map(({ s, pts }) => {
        const isActive = s.id === activeId, extra = sectionIsExtra(s);
        return (
          <g key={s.id} className={`${extra ? 'fp-extra' : ''} ${isActive ? '' : 'fp-other'}`}>
            {s.walls.length > 2 && <polygon points={pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
            {s.walls.map((w, i) => {
              const a = pts[i], b = pts[i + 1];
              return (
                <g key={i}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="fp-wall" strokeWidth={sw} />
                  {isActive && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2} fontSize={fs} className="fp-label" textAnchor="middle" dy={-fs / 3}>{w.lengthFt}'</text>}
                </g>
              );
            })}
            {!isActive && s.walls.length > 2 && (() => {
              const cx = pts.reduce((t, p) => t + p.x, 0) / pts.length, cy = pts.reduce((t, p) => t + p.y, 0) / pts.length;
              return <text x={cx} y={cy} fontSize={fs * 0.85} textAnchor="middle" className="fp-name">{s.label}</text>;
            })()}
          </g>
        );
      })}
      <circle cx={active.origin?.x ?? 0} cy={active.origin?.y ?? 0} r={box.span / 80} className="fp-start" />
      {marks.map(m => {
        const c = kindInfo(m.kind).color, p = m.pts[0], r = box.span / 36;
        return (
          <g key={m.id}>
            {m.pts.length > 1 && <polyline points={m.pts.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke={c} strokeWidth={sw * 1.6} strokeDasharray={`${sw * 4} ${sw * 2}`} />}
            <circle cx={p.x} cy={p.y} r={r} fill={c} stroke="#fff" strokeWidth={sw / 2} />
            <text x={p.x} y={p.y} fontSize={r * 1.2} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700}>{m.n}</text>
          </g>
        );
      })}
      {pending.length > 0 && <polyline points={pending.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#2563eb" strokeWidth={sw * 1.6} />}
      {pending.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={box.span / 90} fill="#2563eb" />)}
    </svg>
  );
}

/** The wall a sketch extra shares with the house: its depth when it sits off the left or right side, else its width. */
function sharedWall(x: SketchExtra, house: Wall[]) {
  if (x.offset_x_ft == null || x.offset_y_ft == null) return x.width_ft;
  const xs = placedVertices({ walls: house }).map(p => p.x);
  const onSide = Math.abs(x.offset_x_ft - Math.max(...xs)) < 1 || Math.abs(x.offset_x_ft + x.width_ft - Math.min(...xs)) < 1;
  return onSide ? x.depth_ft : x.width_ft;
}

/** Garages, porches, stoops and decks: on the drawing, but not crawl space. */
export const sectionIsExtra = (s: Section) => s.areaType === 'porch' || (!s.includeInTotals && s.areaType !== 'attic');

export default function DrawingScreen({ sections, setSections }: {
  sections: Section[]; setSections: Dispatch<SetStateAction<Section[]>>;
}) {
  const [activeId, setActiveId] = useState(sections[0].id);
  const [len, setLen] = useState('');
  const [dir, setDir] = useState(0);
  const [mode, setModeState] = useState<'pad' | 'drag' | 'mark'>(() => {
    try { return localStorage.getItem('talent.drawMode') === 'drag' ? 'drag' : 'pad'; } catch { return 'pad'; }
  });
  const setMode = (m: 'pad' | 'drag' | 'mark') => { setModeState(m); setPending([]); if (m !== 'mark') try { localStorage.setItem('talent.drawMode', m); } catch { /* ignore */ } };
  const [markKind, setMarkKind] = useState<MarkKind>('damage');
  const [pending, setPending] = useState<Point[]>([]);

  const active = sections.find(s => s.id === activeId)!;
  const result = useMemo(() => computeSection(active), [active]);
  const sum = useMemo(() => totals(sections), [sections]);

  const update = (patch: Partial<Section>) =>
    setSections(ss => ss.map(s => (s.id === activeId ? { ...s, ...patch } : s)));

  const addWall = () => {
    const n = parseFloat(len);
    if (!(n > 0)) return;
    update({ walls: [...active.walls, { lengthFt: n, dirDeg: dir }] });
    setLen('');
  };

  // Crew marks: pins go on the section being edited; drain lines are tapped point by point, then finished.
  const addMark = (m: Omit<Mark, 'id'>) => update({ marks: [...(active.marks ?? []), { ...m, id: crypto.randomUUID() }] });
  const patchMark = (id: string, p: Partial<Mark> | null) => setSections(ss => ss.map(s => !s.marks?.some(m => m.id === id) ? s
    : { ...s, marks: p ? s.marks.map(m => (m.id === id ? { ...m, ...p } : m)) : s.marks.filter(m => m.id !== id) }));
  const onTap = (p: Point) => {
    if (isLineKind(markKind)) setPending(ps => [...ps, p]);
    else addMark({ kind: markKind, pts: [p] });
  };
  const finishLine = () => { if (pending.length >= 2) addMark({ kind: markKind, pts: pending }); setPending([]); };
  const marks = numberedMarks(sections);

  const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));

  const applySketch = (walls: Wall[], extras: SketchExtra[]) => {
    if (active.walls.length && !confirm(`Replace the ${active.walls.length} walls already drawn in "${active.label}"?`)) return;
    const added: Section[] = extras.map((x, i) => ({
      ...newSection(sections.length + 1 + i), label: x.label && x.label !== x.kind ? `${x.kind} (${x.label})` : x.kind,
      areaType: 'porch', includeInTotals: false, walls: extraToWalls(x), exterior: true, sharedWallLf: sharedWall(x, walls),
      origin: x.offset_x_ft != null && x.offset_y_ft != null ? { x: x.offset_x_ft, y: x.offset_y_ft } : null,
    }));
    setSections(ss => [...ss.map(s => (s.id === activeId ? { ...s, walls, overridePerimeterLf: null, overrideAreaSf: null } : s)), ...added]);
  };

  return (
    <div className="screen">
      <h2>Foundation drawing</h2>

      <div className="tabs">
        {sections.map(s => (
          <button key={s.id} className={s.id === activeId ? 'tab active' : 'tab'} onClick={() => setActiveId(s.id)}>
            {s.label}
          </button>
        ))}
        <button className="tab add" onClick={() => {
          const s = newSection(sections.length + 1);
          setSections([...sections, s]); setActiveId(s.id);
        }}>+ Section</button>
      </div>

      <div className="row">
        <label>Name <input value={active.label ?? ''} onChange={e => update({ label: e.target.value })} /></label>
        <label>Type
          <select value={active.areaType} onChange={e => update({ areaType: e.target.value as AreaType })}>
            {AREA_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={active.includeInTotals} onChange={e => update({ includeInTotals: e.target.checked })} />
          Crawl space / interior totals
        </label>
        {active.areaType !== 'attic' && (
          <label className="check">
            <input type="checkbox" checked={countsExterior(active)} onChange={e => update({ exterior: e.target.checked })} />
            Exterior perimeter
          </label>
        )}
        {active.areaType !== 'attic' && countsExterior(active) && sections[0].id !== activeId && (
          <label>Wall shared with house (ft)
            <input inputMode="decimal" style={{ width: 70 }} value={active.sharedWallLf ?? ''}
              onChange={e => update({ sharedWallLf: numOrNull(e.target.value) })} />
          </label>
        )}
      </div>
      {active.areaType !== 'attic' && (
        <p className="muted small" style={{ marginTop: 0 }}>
          This section adds {exteriorLf(active)} lf to the exterior perimeter{active.includeInTotals ? ' and counts toward the crawl space' : ', not to the crawl space'}.
          {' '}Garages, porches and stoops: check Exterior perimeter only, and enter the wall they share with the house.
        </p>
      )}

      <SketchImport onUse={applySketch} />

      <div className="chips" style={{ marginBottom: 8 }}>
        <button className={mode === 'pad' ? 'opt active' : 'opt'} onClick={() => setMode('pad')}>Arrow pad</button>
        <button className={mode === 'drag' ? 'opt active' : 'opt'} onClick={() => setMode('drag')}>Drag to draw</button>
        <button className={mode === 'mark' ? 'opt active' : 'opt'} onClick={() => setMode('mark')}>Mark for crews{marks.length ? ` (${marks.length})` : ''}</button>
      </div>

      {mode === 'mark' ? (<>
        <p className="muted small" style={{ marginTop: 0 }}>Pick what you're marking, then tap the drawing where it is. Drain lines: tap each point along the line, then Finish line. The crew gets this map with the job.</p>
        <div className="chips mark-kinds">
          {MARK_KINDS.map(k => (
            <button key={k.kind} className={markKind === k.kind ? 'opt active' : 'opt'} style={{ borderColor: k.color }}
              onClick={() => { setMarkKind(k.kind); setPending([]); }}>
              <span className="mark-dot" style={{ background: k.color }} /> {k.label}
            </button>
          ))}
        </div>
        <PlanSvg sections={sections} activeId={activeId} onTap={onTap} pending={pending} />
        {isLineKind(markKind) && (
          <div className="chips">
            <button className="primary" disabled={pending.length < 2} onClick={finishLine}>Finish line</button>
            <button disabled={!pending.length} onClick={() => setPending(ps => ps.slice(0, -1))}>Undo point</button>
            <button disabled={!pending.length} onClick={() => setPending([])}>Cancel line</button>
          </div>
        )}
        {marks.length > 0 && (
          <ol className="mark-list">
            {marks.map(m => (
              <li key={m.id}>
                <strong>{m.n}.</strong> <span className="mark-dot" style={{ background: kindInfo(m.kind).color }} /> <strong>{kindInfo(m.kind).label}</strong>
                <input placeholder="Note for the crew (e.g. sistered joist, 6 ft)" value={m.note ?? ''} onChange={e => patchMark(m.id, { note: e.target.value })} />
                <button className="x" title="Remove" onClick={() => patchMark(m.id, null)}>×</button>
              </li>
            ))}
          </ol>
        )}
      </>) : mode === 'drag' ? <DragDraw walls={active.walls} origin={active.origin} others={sections.filter(s => s.id !== activeId && s.walls.length).map(s => ({ id: s.id, label: s.label ?? '', pts: placedVertices(s), extra: sectionIsExtra(s) }))} onChange={walls => update({ walls })} /> : (<>
      <PlanSvg sections={sections} activeId={activeId} />

      <div className="wall-entry">
        <input inputMode="decimal" placeholder="Length (ft)" value={len}
          onChange={e => setLen(e.target.value)} onKeyDown={e => e.key === 'Enter' && addWall()} />
        {DIRS.map(d => (
          <button key={d.deg} className={dir === d.deg ? 'dir active' : 'dir'} onClick={() => setDir(d.deg)}>{d.label}</button>
        ))}
        <input className="angle" inputMode="numeric" title="Angle (degrees)" value={dir}
          onChange={e => setDir(((Number(e.target.value) || 0) % 360 + 360) % 360)} />
        <button className="primary" onClick={addWall}>Add wall</button>
        <button onClick={() => update({ walls: active.walls.slice(0, -1) })} disabled={!active.walls.length}>Undo</button>
      </div>
      </>)}

      {active.walls.length > 2 && !result.isClosed && (
        <p className="warn">The shape is {result.closureGapFt} ft from closing. Check a measurement.</p>
      )}

      <table className="results">
        <thead><tr><th></th><th>Calculated</th><th>Rep override</th><th>Used for pricing</th></tr></thead>
        <tbody>
          <tr>
            <td>Linear ft of wall</td>
            <td>{result.calcPerimeterLf}</td>
            <td><input inputMode="decimal" value={active.overridePerimeterLf ?? ''}
              onChange={e => update({ overridePerimeterLf: numOrNull(e.target.value) })} /></td>
            <td><strong>{result.perimeterLf}</strong></td>
          </tr>
          <tr>
            <td>Interior sq ft</td>
            <td>{result.calcAreaSf}</td>
            <td><input inputMode="decimal" value={active.overrideAreaSf ?? ''}
              onChange={e => update({ overrideAreaSf: numOrNull(e.target.value) })} /></td>
            <td><strong>{result.areaSf}</strong></td>
          </tr>
        </tbody>
      </table>
      {result.overridden && (
        <label className="block">Reason for override
          <input value={active.overrideReason ?? ''} onChange={e => update({ overrideReason: e.target.value })} />
        </label>
      )}
      {needsOverrideReview(result) && (
        <p className="warn">Override is {result.overridePct}% off the drawing. Your manager will see a flag.</p>
      )}

      <div className="totals">
        <div><span>Exterior perimeter</span><strong>{sum.exteriorLf} lf</strong></div>
        <div><span>Crawl / foundation wall</span><strong>{sum.perimeterLf} lf</strong></div>
        <div><span>Interior</span><strong>{sum.interiorSf} sq ft</strong></div>
        <div><span>Attic</span><strong>{sum.atticSf} sq ft</strong></div>
      </div>
    </div>
  );
}
