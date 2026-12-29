// "Which spot is this photo of?" (Nathan 2026-12-24): a small copy of the drawing. Tap near a mark and the photo shows up
// at that spot in the 3D view. Taps go to the nearest mark, so fat fingers and crowded drawings still work.
import { useRef } from 'react';
import { fitBox, placedVertices, type Section } from '../lib/footprint';
import { kindInfo, numberedMarks } from '../lib/crewMarks';
import { nearestSpot, spotKinds } from '../lib/crawl3d';
import { MarkIcon } from './PlanEditor';

export const spotsOn = (sections: Section[]) => numberedMarks(sections).filter(m => spotKinds.has(m.kind));
export const spotName = (m: ReturnType<typeof spotsOn>[number]) => `${m.n ? `${m.n}. ` : ''}${kindInfo(m.kind).label}`;

export default function SpotPicker({ sections, value, onPick }: { sections: Section[]; value?: string; onPick: (id: string | undefined) => void }) {
  const svg = useRef<SVGSVGElement>(null), spots = spotsOn(sections), shapes = sections.filter(s => s.walls.length).map(s => placedVertices(s));
  const box = fitBox([...shapes.flat(), ...spots.flatMap(m => m.pts)]), sw = box.span / 150, r = box.span / 34;
  const tap = (e: React.MouseEvent) => {
    const m = svg.current?.getScreenCTM(); if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()), id = nearestSpot(spots, p, box.span / 6);
    if (id) onPick(id);
  };
  return (
    <div className="spot-pick">
      <svg ref={svg} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} className="footprint" role="img" aria-label="Drawing: tap the spot this photo shows" onClick={tap}>
        {shapes.map((s, i) => <polyline key={i} points={s.map(p => `${p.x},${p.y}`).join(' ')} fill="none" className="fp-wall" strokeWidth={sw} />)}
        {spots.map(m => {
          const c = m.pts.length > 1 ? { x: (m.pts[0].x + m.pts[1].x) / 2, y: (m.pts[0].y + m.pts[1].y) / 2 } : m.pts[0], color = kindInfo(m.kind).color;
          return <g key={m.id}>
            {m.pts.length > 1 && <polyline points={m.pts.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color} strokeWidth={sw * 2.4} />}
            {m.id === value && <circle cx={c.x} cy={c.y} r={r * 1.7} fill="#ffd84d" stroke="#1f2328" strokeWidth={sw * 1.2} />}
            {m.pts.length > 1 ? <circle cx={c.x} cy={c.y} r={r * 0.6} fill={color} /> : <MarkIcon kind={m.kind} x={c.x} y={c.y} r={r} n={m.n || undefined} sw={sw} />}
          </g>;
        })}
      </svg>
      <label>Or pick from the list
        <select value={value ?? ''} onChange={e => onPick(e.target.value || undefined)}>
          <option value="">No spot</option>
          {spots.map(m => <option key={m.id} value={m.id}>{spotName(m)}{m.note?.trim() ? `: ${m.note.trim().slice(0, 40)}` : ''}</option>)}
        </select>
      </label>
    </div>
  );
}
