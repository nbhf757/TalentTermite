// Drag-to-draw for the foundation footprint. The rep drags anywhere on the grid; the new wall starts at the end of
// the last wall, snaps to right angles (or 45° when turned on) and to whole feet. Tap a wall to type its exact length.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { fitBox, vertices, type Point, type Wall } from '../lib/footprint';
import { labelAt, wallLabels } from '../lib/crewMarks';

const GRID_FT = 5;
/** Smallest view across (ft) so a rep can drag a 50-60 ft wall from the start (Nathan 2026-12-11). */
export const MIN_VIEW_FT = 80;
/** Pointer this close to an edge (share of the canvas) scrolls the view while dragging. */
const EDGE = 0.12;

/** Where the view centers: on the drawing, but when the drawing is smaller than the minimum view its top-left sits
 *  near the view's top-left, so there is room to drag right and down (the usual way reps draw). */
export function viewFit(b: { x: number; y: number; w: number; h: number }, W: number, H: number) {
  const px = Math.min(W / b.w, H / b.h, W / MIN_VIEW_FT, H / MIN_VIEW_FT);
  const vw = W / px, vh = H / px;
  const at = (lo: number, size: number, view: number) => lo - Math.min(view * 0.1, (view - size) / 2) + view / 2;
  return { cx: at(b.x, b.w, vw), cy: at(b.y, b.h, vh), px };
}

type Drag = { sx: number; sy: number; wall: Wall | null; onWall: number | null };
export type OtherShape = { id: string; label: string; pts: Point[]; extra: boolean };

export function snapWall(dxFt: number, dyFt: number, allow45: boolean, stepFt = 1): Wall | null {
  const len = Math.hypot(dxFt, dyFt);
  const step = allow45 ? 45 : 90;
  const raw = (Math.atan2(dyFt, dxFt) * 180) / Math.PI;
  const dirDeg = ((Math.round(raw / step) * step) % 360 + 360) % 360;
  // project onto the snapped direction so the length matches what the finger shows
  const r = (dirDeg * Math.PI) / 180;
  const proj = dxFt * Math.cos(r) + dyFt * Math.sin(r);
  const lengthFt = Math.round(Math.max(proj, 0) / stepFt) * stepFt;
  return len < stepFt / 2 || lengthFt < stepFt ? null : { lengthFt, dirDeg };
}

/** Adds a dragged wall. Pulling back over the last wall (overshoot, then correct) shortens that wall instead of
 *  stacking a second wall on top of it, which double counted the perimeter (Nathan 2026-12-11); going on in the
 *  same direction lengthens it. */
export function addWall(walls: Wall[], w: Wall): Wall[] {
  const last = walls[walls.length - 1];
  if (!last) return [w];
  const turn = ((w.dirDeg - last.dirDeg) % 360 + 360) % 360;
  const keep = walls.slice(0, -1);
  if (Math.abs(turn) < 0.01 || Math.abs(turn - 360) < 0.01) return [...keep, { ...last, lengthFt: last.lengthFt + w.lengthFt }];
  if (Math.abs(turn - 180) > 0.01) return [...walls, w];
  const left = Math.round((last.lengthFt - w.lengthFt) * 100) / 100;
  if (left > 0) return [...keep, { ...last, lengthFt: left }];
  if (left < 0) return [...keep, { ...w, lengthFt: -left }];
  return keep;
}

/** Wall that closes the shape back to the starting corner, or null when already closed. */
export function closingWall(walls: Wall[]): Wall | null {
  const pts = vertices(walls); const last = pts[pts.length - 1];
  const gap = Math.hypot(last.x, last.y);
  if (walls.length < 2 || gap <= 0.5) return null;
  const dirDeg = Math.round((((Math.atan2(-last.y, -last.x) * 180) / Math.PI) % 360 + 360) % 360 * 10) / 10;
  return { lengthFt: Math.round(gap * 10) / 10, dirDeg };
}

export default function DragDraw({ walls, onChange, origin, others = [] }: {
  walls: Wall[]; onChange: (w: Wall[]) => void; origin?: Point | null; others?: OtherShape[];
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1); // 1 = the whole drawing fits with a margin (Nathan 2026-11-24)
  const [allow45, setAllow45] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [frozen, setFrozen] = useState<{ cx: number; cy: number; px: number } | null>(null); // keep the view still while dragging

  const o = origin ?? { x: 0, y: 0 };
  const pts = useMemo(() => vertices(walls).map(p => ({ x: p.x + o.x, y: p.y + o.y })), [walls, o.x, o.y]);
  const dims = useMemo(() => wallLabels(pts), [pts]);
  const last = pts[pts.length - 1];
  const W = 340, H = 300;
  const fit = useMemo(() => {
    return viewFit(fitBox([...pts, ...others.flatMap(x => x.pts)], 0.12, 6), W, H);
  }, [pts, others]);
  const { cx, cy } = frozen ?? fit;
  const pxPerFt = frozen?.px ?? Math.min(Math.max(fit.px * zoom, 0.5), 40);
  const viewW = W / pxPerFt, viewH = H / pxPerFt;
  const vx = cx - viewW / 2, vy = cy - viewH / 2;

  const toFt = (e: RPointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: vx + ((e.clientX - r.left) / r.width) * viewW, y: vy + ((e.clientY - r.top) / r.height) * viewH };
  };
  // Scroll while dragging (Nathan 2026-12-11): with the finger near an edge the view slides that way and the wall
  // keeps growing, so a long wall never runs off the screen.
  const ptr = useRef<{ x: number; y: number } | null>(null);
  const live = useRef({ drag, frozen, allow45 });
  live.current = { drag, frozen, allow45 };
  const dragging = drag != null;
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const { drag: d, frozen: f, allow45: a45 } = live.current, el = svgRef.current, q = ptr.current;
      if (!d || !f || !el || !q) return;
      const r = el.getBoundingClientRect();
      const fx = (q.x - r.left) / r.width, fy = (q.y - r.top) / r.height;
      const push = (t: number) => Math.max(-1.5, Math.min(1.5, t < EDGE ? (t - EDGE) / EDGE : t > 1 - EDGE ? (t - 1 + EDGE) / EDGE : 0));
      const dx = push(fx), dy = push(fy);
      if (!dx && !dy) return;
      const step = (W / f.px) * 0.012; // about 1% of the view per frame at the very edge
      const nf = { ...f, cx: f.cx + dx * step, cy: f.cy + dy * step };
      const vw = W / nf.px, vh = H / nf.px;
      const p = { x: nf.cx - vw / 2 + fx * vw, y: nf.cy - vh / 2 + fy * vh };
      setFrozen(nf);
      setDrag({ ...d, wall: snapWall(p.x - d.sx, p.y - d.sy, a45) });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dragging]);

  const down = (e: RPointerEvent<SVGSVGElement>) => {
    ptr.current = { x: e.clientX, y: e.clientY };
    // a tap on a wall selects it; a drag (even one starting on a wall) draws the next wall
    const wallEl = (e.target as Element).closest('.dd-wall');
    svgRef.current?.setPointerCapture?.(e.pointerId);
    const p = toFt(e); setFrozen({ cx, cy, px: pxPerFt });
    setDrag({ sx: p.x, sy: p.y, wall: null, onWall: wallEl ? Number(wallEl.getAttribute('data-i')) : null });
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    ptr.current = { x: e.clientX, y: e.clientY };
    if (!drag) return;
    const p = toFt(e);
    setDrag({ ...drag, wall: snapWall(p.x - drag.sx, p.y - drag.sy, allow45) });
  };
  const up = () => {
    if (drag?.wall) { onChange(addWall(walls, drag.wall)); setSel(null); }
    else if (drag) setSel(drag.onWall);
    setDrag(null); setFrozen(null);
  };

  const preview = drag?.wall ? (() => {
    const r = (drag.wall.dirDeg * Math.PI) / 180;
    return { x: last.x + drag.wall.lengthFt * Math.cos(r), y: last.y + drag.wall.lengthFt * Math.sin(r) };
  })() : null;
  const close = closingWall(walls);
  const gridLines = [];
  for (let gx = Math.floor(vx / GRID_FT) * GRID_FT; gx <= vx + viewW; gx += GRID_FT) gridLines.push(<line key={`x${gx}`} x1={gx} y1={vy} x2={gx} y2={vy + viewH} className="dd-grid" />);
  for (let gy = Math.floor(vy / GRID_FT) * GRID_FT; gy <= vy + viewH; gy += GRID_FT) gridLines.push(<line key={`y${gy}`} x1={vx} y1={gy} x2={vx + viewW} y2={gy} className="dd-grid" />);
  const fs = 12 / pxPerFt, sw = 2.5 / pxPerFt;

  return (
    <div className="dragdraw">
      <svg ref={svgRef} viewBox={`${vx} ${vy} ${viewW} ${viewH}`} className="dd-canvas"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {gridLines}
        <text x={vx + 6 / pxPerFt} y={vy + viewH - 8 / pxPerFt} fontSize={11 / pxPerFt} className="fp-scale-text" pointerEvents="none">Grid squares are {GRID_FT} ft</text>
        {others.map(x => (
          <g key={x.id} className={`fp-other ${x.extra ? 'fp-extra' : ''}`}>
            {x.pts.length > 3 && <polygon points={x.pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
            <polyline points={x.pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-wall" fill="none" strokeWidth={sw} />
            {x.pts.length > 3 && <text x={x.pts.reduce((t, p) => t + p.x, 0) / x.pts.length} y={x.pts.reduce((t, p) => t + p.y, 0) / x.pts.length} fontSize={fs} textAnchor="middle" className="fp-name">{x.label}</text>}
          </g>
        ))}
        {/* Exterior dimensions on every wall (Nathan 2026-12-04) */}
        {walls.length > 2 && <polygon points={pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
        {walls.map((_w, i) => {
          const a = pts[i], b = pts[i + 1], dim = dims.find(d => d.i === i), at = dim && labelAt(dim, dim.text.length * fs * 0.55, fs, fs * 0.3);
          return (
            <g key={i} className="dd-wall" data-i={i}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={14 / pxPerFt} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={sel === i ? 'fp-wall dd-sel' : 'fp-wall'} strokeWidth={sw} />
              {dim && at && <text x={at.x} y={at.y} fontSize={fs} textAnchor="middle" dominantBaseline="central" className="fp-label" pointerEvents="none">{dim.text}</text>}
            </g>
          );
        })}
        {preview && (<>
          <line x1={last.x} y1={last.y} x2={preview.x} y2={preview.y} className="dd-preview" strokeWidth={sw} />
          <text x={(last.x + preview.x) / 2} y={(last.y + preview.y) / 2} dy={-fs / 2} fontSize={fs * 1.3} textAnchor="middle" className="dd-preview-label">{drag!.wall!.lengthFt}'</text>
        </>)}
        <circle cx={o.x} cy={o.y} r={4 / pxPerFt} className="fp-start" />
        <circle cx={last.x} cy={last.y} r={6 / pxPerFt} className="dd-end" />
      </svg>
      <p className="muted small">Drag anywhere to draw the next wall from the blue dot. Walls snap to {allow45 ? '45°' : 'right angles'} and whole feet. Tap a wall to type its exact length. Grid squares are {GRID_FT} ft.</p>
      <div className="row">
        <button onClick={() => setZoom(z => Math.min(z * 1.4, 6))}>Zoom in</button>
        <button onClick={() => setZoom(z => Math.max(z / 1.4, 0.3))}>Zoom out</button>
        {zoom !== 1 && <button onClick={() => setZoom(1)}>Fit drawing</button>}
        <label className="check"><input type="checkbox" checked={allow45} onChange={e => setAllow45(e.target.checked)} /> Allow 45°</label>
        <button onClick={() => { onChange(walls.slice(0, -1)); setSel(null); }} disabled={!walls.length}>Undo</button>
        {close && <button className="primary" onClick={() => onChange([...walls, close])}>Close shape ({close.lengthFt}')</button>}
      </div>
      {sel != null && walls[sel] && (
        <div className="row dd-edit">
          <label>Wall {sel + 1} length (ft)
            <input inputMode="decimal" autoFocus defaultValue={walls[sel].lengthFt} key={sel}
              onBlur={e => { const n = parseFloat(e.target.value); if (n > 0) onChange(walls.map((w, i) => (i === sel ? { ...w, lengthFt: n } : w))); }}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          </label>
          <button onClick={() => { onChange(walls.filter((_, i) => i !== sel)); setSel(null); }}>Delete wall</button>
          <button onClick={() => setSel(null)}>Done</button>
        </div>
      )}
    </div>
  );
}
