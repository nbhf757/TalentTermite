// The drawing on the Drawing screen (Nathan 2026-12-04, ArcSite style). One SVG for every mode:
//  - view:  the plan with wall lengths and marks
//  - mark:  tap to place the chosen product/finding; press and drag any mark (or a point of a line/area) to move it;
//           tap a mark to select it (then delete it from the toolbar)
//  - shape: press and drag a corner of the section being edited; tap a "+" in the middle of a wall to add a corner
import { useRef, useState, type MouseEvent, type MutableRefObject, type PointerEvent } from 'react';
import { fitBox, placedVertices, type Point, type Section } from '../lib/footprint';
import { gridStep, kindInfo, labelAt, numberedMarks, textExtent, textLines, TEXT_FT, wallLabels, type MarkKind } from '../lib/crewMarks';
import { corners } from '../lib/shapeEdit';

type Grab = { type: 'mark'; id: string; idx: number } | { type: 'corner'; idx: number } | { type: 'resize'; id: string };

/** Icon for a product or finding, drawn at (x, y) with radius r. Shared by the drawing and the palette. */
export function MarkIcon({ kind, x, y, r, n, sw }: { kind: MarkKind; x: number; y: number; r: number; n?: number; sw: number }) {
  const k = kindInfo(kind);
  if (k.shape === 'square') return (
    <g>
      <rect x={x - r * 0.8} y={y - r * 0.8} width={r * 1.6} height={r * 1.6} fill="#fff" stroke={k.color} strokeWidth={sw} />
      <rect x={x - r * 0.45} y={y - r * 0.45} width={r * 0.9} height={r * 0.9} fill={k.color} />
    </g>
  );
  if (k.shape === 'x') return (
    <g>
      <g stroke={k.color} strokeWidth={r * 0.45} strokeLinecap="round">
        <line x1={x - r * 0.8} y1={y - r * 0.8} x2={x + r * 0.8} y2={y + r * 0.8} /><line x1={x + r * 0.8} y1={y - r * 0.8} x2={x - r * 0.8} y2={y + r * 0.8} />
      </g>
      {n ? <text x={x + r * 1.1} y={y - r * 0.9} fontSize={r * 1.1} fill={k.color} fontWeight={700} pointerEvents="none">{n}</text> : null}
    </g>
  );
  if (k.shape === 'z') return (
    <text x={x} y={y} fontSize={r * 2.6} textAnchor="middle" dominantBaseline="central" fill={k.color} fontWeight={900}
      fontFamily="Arial, Helvetica, sans-serif" stroke="#fff" strokeWidth={r * 0.18} paintOrder="stroke" pointerEvents="none">Z</text>
  );
  const label = n ? String(n) : k.letter ?? '';
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={k.color} stroke="#fff" strokeWidth={sw / 2} />
      {label && <text x={x} y={y} fontSize={r * 1.15} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700} pointerEvents="none">{label}</text>}
    </g>
  );
}

export type ToPt = (e: { clientX: number; clientY: number }) => Point | null;

/** Light grid behind the drawing with a scale bar in the bottom-left corner (Nathan 2026-12-04). */
export function GridScale({ box, sw, fs }: { box: { x: number; y: number; w: number; h: number; span: number }; sw: number; fs: number }) {
  // The view can be wider or taller than the box (the SVG keeps its shape), so the grid runs a box past each side.
  const step = gridStep(box.span), lines = [], x1 = box.x - box.w, x2 = box.x + 2 * box.w, y1 = box.y - box.h, y2 = box.y + 2 * box.h;
  for (let gx = Math.ceil(x1 / step) * step; gx <= x2; gx += step) lines.push(<line key={`x${gx}`} x1={gx} y1={y1} x2={gx} y2={y2} />);
  for (let gy = Math.ceil(y1 / step) * step; gy <= y2; gy += step) lines.push(<line key={`y${gy}`} x1={x1} y1={gy} x2={x2} y2={gy} />);
  const bar = step * (step <= 2 ? 5 : 2), x0 = box.x + fs * 0.6, y0 = box.y + box.h - fs * 0.7, t = fs * 0.32;
  return (
    <g pointerEvents="none" aria-hidden="true">
      <g className="fp-grid" strokeWidth={sw * 0.45}>{lines}</g>
      <g className="fp-scale" strokeWidth={sw * 0.9}>
        <line x1={x0} y1={y0} x2={x0 + bar} y2={y0} />
        <line x1={x0} y1={y0 - t} x2={x0} y2={y0 + t} /><line x1={x0 + bar} y1={y0 - t} x2={x0 + bar} y2={y0 + t} />
        <text x={x0 + bar + fs * 0.3} y={y0} fontSize={fs * 0.7} dominantBaseline="central" stroke="none">{bar} ft  (grid {step} ft)</text>
      </g>
    </g>
  );
}

/** Text the rep typed onto the drawing; multi-line, letter height in feet. */
export function DrawnText({ x, y, text, ft, color = '#111827', placeholder }: { x: number; y: number; text: string; ft: number; color?: string; placeholder?: string }) {
  const lines = text.trim() ? textLines(text) : [placeholder ?? ''];
  return (
    <text x={x} y={y} fontSize={ft} fill={text.trim() ? color : '#9ca3af'} fontWeight={600} className="fp-text" style={{ paintOrder: 'stroke', stroke: '#fff', strokeWidth: ft * 0.18, strokeLinejoin: 'round' }}>
      {lines.map((l, i) => <tspan key={i} x={x} dy={i ? ft * 1.2 : 0}>{l || '\u00a0'}</tspan>)}
    </text>
  );
}

export default function PlanEditor({ sections, activeId, mode = 'view', pending = [], selected, onTap, onMove, onResize, onSelect, onCorner, onAddCorner, selCorner, onSelectCorner, toPtRef }: {
  sections: Section[]; activeId: string; mode?: 'view' | 'mark' | 'shape'; pending?: Point[];
  selected?: string | null; onSelect?: (id: string | null) => void;
  onTap?: (p: Point) => void; onMove?: (id: string, idx: number, p: Point) => void; onResize?: (id: string, p: Point) => void;
  onCorner?: (idx: number, p: Point) => void; onAddCorner?: (wall: number) => void;
  selCorner?: number | null; onSelectCorner?: (i: number | null) => void;
  toPtRef?: MutableRefObject<ToPt | null>;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [grab, setGrab] = useState<Grab | null>(null);
  const moved = useRef(false), justDragged = useRef(false);
  const frozen = useRef<ReturnType<typeof fitBox> | null>(null);

  const active = sections.find(s => s.id === activeId)!;
  const all = sections.filter(s => s.walls.length);
  const placed = all.map(s => ({ s, pts: placedVertices(s) }));
  const marks = numberedMarks(sections);
  const texts = marks.filter(m => m.kind === 'text').map(m => ({ m, e: textExtent({ ...m, note: m.note?.trim() ? m.note : 'Text' }) }));
  const fitted = fitBox([...placed.flatMap(p => p.pts), ...placedVertices({ walls: [], origin: active.origin }), ...marks.flatMap(m => m.pts), ...texts.map(t => t.e.corner), ...pending]);
  const box = grab && frozen.current ? frozen.current : fitted; // keep the view still while dragging
  const fs = box.span / 22, sw = box.span / 150, r = box.span / 38;
  const order = [...placed.filter(p => p.s.id !== activeId), ...placed.filter(p => p.s.id === activeId)];

  const toPt: ToPt = e => {
    const m = ref.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
  };
  if (toPtRef) toPtRef.current = toPt;

  if (active.walls.length < 1 && all.length === 0) return <div className="svg-empty">Add the first wall to start the drawing.</div>;

  const start = (g: Grab) => (e: PointerEvent<SVGElement>) => {
    if (mode === 'view') return;
    e.stopPropagation(); frozen.current = box; moved.current = false;
    ref.current?.setPointerCapture?.(e.pointerId); setGrab(g);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (!grab) return;
    const p = toPt(e); if (!p) return;
    moved.current = true;
    if (grab.type === 'mark') onMove?.(grab.id, grab.idx, p); else if (grab.type === 'resize') onResize?.(grab.id, p); else onCorner?.(grab.idx, p);
  };
  const end = () => {
    if (!grab) return;
    if (!moved.current) { // a tap on a mark or corner selects it
      if (grab.type === 'mark') onSelect?.(selected === grab.id ? null : grab.id); else if (grab.type === 'corner') onSelectCorner?.(selCorner === grab.idx ? null : grab.idx);
    }
    justDragged.current = true; setGrab(null);
  };
  const click = (e: MouseEvent<SVGSVGElement>) => {
    if (justDragged.current) { justDragged.current = false; return; }
    if (mode !== 'mark') return;
    const p = toPt(e); if (p) onTap?.(p);
  };

  const activeCorners = mode === 'shape' ? corners(active) : [];
  const activePts = placedVertices(active);
  return (
    <svg ref={ref} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} className={`footprint${mode !== 'view' ? ' marking' : ''}`} role="img" aria-label="Foundation drawing"
      onClick={click} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <defs>
        <pattern id="hatch" width={sw * 6} height={sw * 6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={sw * 6} stroke="#9ca3af" strokeWidth={sw} />
        </pattern>
      </defs>
      <GridScale box={box} sw={sw} fs={fs} />
      {order.map(({ s, pts }) => {
        const isActive = s.id === activeId, extra = s.areaType === 'porch' || (!s.includeInTotals && s.areaType !== 'attic');
        return (
          <g key={s.id} className={`${extra ? 'fp-extra' : ''} ${isActive ? '' : 'fp-other'}`}>
            {s.walls.length > 2 && <polygon points={pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
            {s.walls.map((_w, i) => {
              const a = pts[i], b = pts[i + 1];
              return (
                <g key={i}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="fp-wall" strokeWidth={sw} />
                </g>
              );
            })}
            {/* Exterior dimensions on every wall of every section (Nathan 2026-12-04) */}
            {wallLabels(pts).map((l, k) => { const t = isActive ? fs : fs * 0.8, c = labelAt(l, l.text.length * t * 0.55, t, t * 0.3); return <text key={`d${k}`} x={c.x} y={c.y} fontSize={t} textAnchor="middle" dominantBaseline="central" className="fp-label" pointerEvents="none">{l.text}</text>; })}
            {!isActive && s.walls.length > 2 && (() => {
              const cx = pts.reduce((t, p) => t + p.x, 0) / pts.length, cy = pts.reduce((t, p) => t + p.y, 0) / pts.length;
              return <text x={cx} y={cy} fontSize={fs * 0.85} textAnchor="middle" className="fp-name">{s.label}</text>;
            })()}
          </g>
        );
      })}
      {mode !== 'shape' && <circle cx={active.origin?.x ?? 0} cy={active.origin?.y ?? 0} r={box.span / 80} className="fp-start" />}

      {/* Hatched work areas first, so products sit on top */}
      {marks.filter(m => kindInfo(m.kind).shape === 'area').map(m => {
        const [a, b] = m.pts, x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        return (
          <g key={m.id} className={selected === m.id ? 'mark-selected' : undefined}>
            <rect x={x} y={y} width={w} height={h} fill="url(#hatch)" stroke="#6b7280" strokeWidth={sw} strokeDasharray={`${sw * 3} ${sw * 2}`} />
            <text x={x + w / 2} y={y + h / 2} fontSize={fs * 0.8} textAnchor="middle" dominantBaseline="central" fill="#374151" pointerEvents="none">Work area {Math.round(w * h)} sf</text>
            {mode === 'mark' && m.pts.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={r * 0.6} fill="#fff" stroke="#6b7280" strokeWidth={sw} className="mark-handle" onPointerDown={start({ type: 'mark', id: m.id, idx: i })} />)}
          </g>
        );
      })}

      {/* Typed text (Nathan 2026-12-04): drag it to move it; when selected, drag the corner handle to make it bigger or smaller */}
      {texts.map(({ m, e }) => (
        <g key={m.id} className={selected === m.id ? 'mark-selected' : undefined}>
          {mode === 'mark' && <rect x={e.x - sw * 2} y={e.y - sw * 2} width={e.w + sw * 4} height={e.h + sw * 4} fill="transparent"
            stroke={selected === m.id ? '#111827' : 'none'} strokeWidth={sw} strokeDasharray={`${sw * 2} ${sw * 2}`}
            className="mark-handle" onPointerDown={start({ type: 'mark', id: m.id, idx: 0 })} />}
          <g pointerEvents="none"><DrawnText x={m.pts[0].x} y={m.pts[0].y} text={m.note ?? ''} ft={m.textFt ?? TEXT_FT} placeholder="Type the text below" /></g>
          {mode === 'mark' && selected === m.id && (
            <rect x={e.corner.x - r * 0.5} y={e.corner.y - r * 0.5} width={r} height={r} fill="#fff" stroke="#111827" strokeWidth={sw * 1.2}
              className="mark-handle text-resize" aria-label="Resize text" onPointerDown={start({ type: 'resize', id: m.id })} />
          )}
        </g>
      ))}

      {marks.filter(m => !['area', 'text'].includes(kindInfo(m.kind).shape)).map(m => {
        const k = kindInfo(m.kind), p = m.pts[0];
        const isBeam = m.kind === 'beam';
        return (
          <g key={m.id} className={selected === m.id ? 'mark-selected' : undefined}>
            {m.pts.length > 1 && <polyline points={m.pts.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke={k.color}
              strokeWidth={sw * (isBeam ? 3 : 1.6)} strokeDasharray={isBeam ? undefined : `${sw * 4} ${sw * 2}`} strokeLinecap="round"
              onPointerDown={mode === 'mark' ? start({ type: 'mark', id: m.id, idx: 0 }) : undefined} />}
            {mode === 'mark' && m.pts.slice(1).map((q, i) => (
              <circle key={i} cx={q.x} cy={q.y} r={r * 0.55} fill="#fff" stroke={k.color} strokeWidth={sw} className="mark-handle" onPointerDown={start({ type: 'mark', id: m.id, idx: i + 1 })} />
            ))}
            <g className={mode === 'mark' ? 'mark-handle' : undefined} onPointerDown={start({ type: 'mark', id: m.id, idx: 0 })}>
              {k.shape === 'line'
                ? <circle cx={p.x} cy={p.y} r={r * 0.6} fill={k.color} stroke="#fff" strokeWidth={sw / 2} />
                : <MarkIcon kind={m.kind} x={p.x} y={p.y} r={r} n={m.n || undefined} sw={sw} />}
            </g>
            {selected === m.id && <circle cx={p.x} cy={p.y} r={r * 1.5} fill="none" stroke="#111827" strokeWidth={sw} strokeDasharray={`${sw * 2} ${sw * 2}`} pointerEvents="none" />}
          </g>
        );
      })}

      {pending.length > 0 && <polyline points={pending.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#111827" strokeWidth={sw * 1.4} strokeDasharray={`${sw * 2} ${sw * 2}`} />}
      {pending.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={box.span / 90} fill="#111827" />)}

      {/* Shape editing: corner handles and "+" to add a corner mid-wall */}
      {mode === 'shape' && active.walls.map((_, i) => {
        const a = activePts[i], b = activePts[i + 1];
        if (!a || !b) return null;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        return (
          <g key={`add${i}`} className="mark-handle" onClick={e => { e.stopPropagation(); onAddCorner?.(i); }}>
            <circle cx={mx} cy={my} r={r * 0.6} fill="#fff" stroke="#16a34a" strokeWidth={sw} />
            <text x={mx} y={my} fontSize={r} textAnchor="middle" dominantBaseline="central" fill="#16a34a" fontWeight={700} pointerEvents="none">+</text>
          </g>
        );
      })}
      {activeCorners.map((q, i) => (
        <circle key={`c${i}`} cx={q.x} cy={q.y} r={r * 0.75} fill={selCorner === i ? '#111827' : '#fff'} stroke="#111827" strokeWidth={sw * 1.2}
          className="mark-handle" onPointerDown={start({ type: 'corner', idx: i })} />
      ))}
    </svg>
  );
}
