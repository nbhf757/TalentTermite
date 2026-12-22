// The drawing on the Drawing screen (Nathan 2026-12-04, ArcSite style). One SVG for every mode:
//  - view:  the plan with wall lengths and marks
//  - mark:  tap to place the chosen product/finding; press and drag any mark (or a point of a line/area) to move it;
//           tap a mark to select it (then delete it from the toolbar)
//  - shape: press and drag a corner of the section being edited; tap a "+" in the middle of a wall to add a corner
import { useEffect, useId, useRef, useState, type MouseEvent, type MutableRefObject, type PointerEvent } from 'react';
import { fitBox, placedVertices, type Point, type Section } from '../lib/footprint';
import { crowdedLines, gridStep, kindInfo, labelLayout, straighten, lineMid, numberedMarks, snapPoint, textExtent, textLines, TEXT_FT, type MarkKind } from '../lib/crewMarks';
import { corners } from '../lib/shapeEdit';
import { isPanWheel } from './DragDraw';
import { HOLD_MS, isQuickPinch } from '../lib/gestures';
import Lens from './Lens';

/** What the rep has switched off on the drawing (Nathan 2026-12-21). */
export type Hide = { lengths?: boolean; marks?: boolean; text?: boolean; others?: boolean };

type Grab = { type: 'mark'; id: string; idx: number } | { type: 'corner'; idx: number } | { type: 'resize'; id: string }
  // Tyler 2026-12-15: move a whole line or box (same length and size), or the whole section in Edit shape
  | { type: 'whole'; id: string; from: Point; pts0: Point[] } | { type: 'section'; from: Point };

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
  if (k.shape === 'line') return ( // palette / single-point joists: a short line with its letter in the middle
    <g>
      <line x1={x - r} y1={y + r * 0.6} x2={x + r} y2={y - r * 0.6} stroke={k.color} strokeWidth={k.solid ? r * 0.35 : r * 0.25} strokeDasharray={k.solid ? undefined : `${r * 0.4} ${r * 0.2}`} />
      {k.letter && <><circle cx={x} cy={y} r={r * 0.62} fill={k.color} stroke="#fff" strokeWidth={sw / 2} />
        <text x={x} y={y} fontSize={r * 0.8} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700} pointerEvents="none">{k.letter}</text></>}
    </g>
  );
  // Small number beside icons that have no room for it inside (X, hammer, letters).
  const num = n ? <text x={x + r * 1.1} y={y - r * 0.9} fontSize={r * 1.1} fill={k.color} fontWeight={700} pointerEvents="none">{n}</text> : null;
  const glyph = (t: string, size: number) => (
    <text x={x} y={y} fontSize={size} textAnchor="middle" dominantBaseline="central" fill={k.color} fontWeight={900}
      fontFamily="Arial, Helvetica, sans-serif" stroke="#fff" strokeWidth={r * 0.18} paintOrder="stroke" pointerEvents="none">{t}</text>
  );
  // Crawl space door: big Z. Other access: the same Z at icon size (Nathan 2026-12-11).
  if (k.shape === 'z') return <g>{glyph('Z', r * (k.small ? 1.9 : 2.6))}{num}</g>;
  if (k.shape === 'glyph') return <g>{glyph(k.letter ?? '', r * 2)}{num}</g>;
  if (k.shape === 'burst') {
    const pts = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, rr = i % 2 ? r * 1.0 : r * 1.25; return `${x + rr * Math.cos(a)},${y + rr * Math.sin(a)}`; }).join(' ');
    return (
      <g>
        <polygon points={pts} fill={k.color} stroke="#fff" strokeWidth={sw / 2} />
        <text x={x} y={y} fontSize={r * 0.95} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={800} pointerEvents="none">{k.letter}</text>
        {n ? <text x={x + r * 1.35} y={y - r * 1.05} fontSize={r * 1.1} fill={k.color} fontWeight={700} pointerEvents="none">{n}</text> : null}
      </g>
    );
  }
  if (k.shape === 'hammer') return (
    <g>
      <circle cx={x} cy={y} r={r * 1.1} fill="#fff" stroke={k.color} strokeWidth={sw / 2} />
      <g transform={`rotate(-40 ${x} ${y})`} fill={k.color}>
        <rect x={x - r * 0.13} y={y - r * 0.35} width={r * 0.26} height={r * 1.15} rx={r * 0.08} />
        <rect x={x - r * 0.6} y={y - r * 0.72} width={r * 1.2} height={r * 0.42} rx={r * 0.08} />
      </g>
      {num}
    </g>
  );
  // Vent cover (Nathan 2026-12-14): a small louvered grille.
  if (k.shape === 'vent') return (
    <g>
      <rect x={x - r * 1.1} y={y - r * 0.75} width={r * 2.2} height={r * 1.5} rx={r * 0.15} fill="#fff" stroke={k.color} strokeWidth={r * 0.22} />
      {[-0.38, 0, 0.38].map(t => <line key={t} x1={x - r * 0.75} y1={y + r * t} x2={x + r * 0.75} y2={y + r * t} stroke={k.color} strokeWidth={r * 0.18} strokeLinecap="round" />)}
      {num}
    </g>
  );
  if (k.shape === 'tree') return (
    <g>
      <circle cx={x} cy={y} r={r * 1.3} fill="#d9f99d" fillOpacity={0.6} stroke={k.color} strokeWidth={sw} strokeDasharray={`${sw * 2} ${sw}`} />
      <circle cx={x} cy={y} r={r * 0.25} fill={k.color} />
    </g>
  );
  // Circle with the letter inside; numbered ones with a letter (Standing water W) show the number beside it.
  const inside = k.letter || (n ? String(n) : '');
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={k.color} stroke="#fff" strokeWidth={sw / 2} />
      {inside && <text x={x} y={y} fontSize={r * 1.15} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700} pointerEvents="none">{inside}</text>}
      {k.letter && num}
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

type Box = { x: number; y: number; w: number; h: number; span: number };

export default function PlanEditor({ sections, activeId, mode = 'view', pending = [], selected, onTap, onMove, onResize, onSelect, onCorner, onAddCorner, selCorner, onSelectCorner, toPtRef, placing = 'pin', onBox, onLine, onNameTap, onMoveWhole, onMoveSection, lineKind = null, straight = false, ghosts = [], hide = {}, onHold }: {
  sections: Section[]; activeId: string; mode?: 'view' | 'mark' | 'shape'; pending?: Point[];
  /** What the armed tool draws (Nathan 2026-12-11): 'line' taps land on piers and beams instead of picking them;
   *  'area' boxes are pressed and dragged corner to corner (onBox). */
  placing?: 'none' | 'pin' | 'line' | 'area'; onBox?: (a: Point, b: Point) => void;
  /** The line tool picked (beam, joist...): pressing a line of the same kind grabs it instead of starting a new one. */
  lineKind?: MarkKind | null;
  /** Beams and joists: the line being drawn goes only straight across or up and down (Nathan 2026-12-21). */
  straight?: boolean;
  /** Faint copies shown before they are added (the Repeat rows preview, Nathan 2026-12-21). */
  ghosts?: { kind: MarkKind; pts: Point[] }[];
  /** Show / hide while drawing (Nathan 2026-12-21). Hidden things can't be tapped; the proposal always shows them all. */
  hide?: Hide;
  /** Line tools: press and drag from start to end draws the line in one go (Nathan 2026-12-14), as well as two taps. */
  onLine?: (a: Point, b: Point) => void;
  /** Mark mode: the rep tapped a section's name on the drawing (to reword, resize or move it, Nathan 2026-12-14). */
  onNameTap?: (sectionId: string, at: Point, ft: number) => void;
  /** Touch and hold a mark (Nathan 2026-12-21): its menu at that spot (client px). */
  onHold?: (id: string, at: { x: number; y: number }) => void;
  selected?: string | null; onSelect?: (id: string | null) => void;
  onTap?: (p: Point) => void; onMove?: (id: string, idx: number, p: Point) => void; onResize?: (id: string, p: Point) => void;
  onCorner?: (idx: number, p: Point) => void; onAddCorner?: (wall: number) => void;
  selCorner?: number | null; onSelectCorner?: (i: number | null) => void;
  toPtRef?: MutableRefObject<ToPt | null>;
  /** Moves a whole mark to these points (a line or box keeps its length and size). */
  onMoveWhole?: (id: string, pts: Point[]) => void;
  /** Edit shape: the whole section slid by (dx, dy) ft since the press; end = the press is over. */
  onMoveSection?: (dx: number, dy: number, end?: boolean) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [grab, setGrab] = useState<Grab | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null), held = useRef(false), holdAt = useRef<{ x: number; y: number } | null>(null);
  const stopHold = () => { if (holdTimer.current) clearTimeout(holdTimer.current); holdTimer.current = null; };
  useEffect(() => stopHold, []);
  const gid = 'pe' + useId().replace(/[^a-zA-Z0-9]/g, '');
  /** Magnifier while a finger or pencil drags a mark, corner or line end (Nathan 2026-12-21). */
  const [lens, setLens] = useState<{ at: Point; x: number; y: number; w: number; h: number } | null>(null);
  const lensFor = (e: PointerEvent<SVGSVGElement>, at: Point) => {
    if (e.pointerType === 'mouse' || fingers.current.size > 1) { setLens(null); return; }
    const rc = ref.current!.getBoundingClientRect();
    setLens({ at, x: e.clientX - rc.left, y: e.clientY - rc.top, w: rc.width, h: rc.height });
  };
  const moved = useRef(false), justDragged = useRef(false), downAt = useRef<Point | null>(null);
  // Area box or line being dragged out; fromMark: a line started on a pier/beam (a short press is a tap on it)
  type Rub = { a: Point; b: Point; line?: boolean; fromMark?: boolean };
  const [box1, setBox1State] = useState<Rub | null>(null);
  const rub = useRef<Rub | null>(null); // the latest, even before React re-renders (fast drags lost their last move)
  const setBox1 = (v: Rub | null) => { rub.current = v; setBox1State(v); };
  const frozen = useRef<Box | null>(null);
  const [zoomBox, setZoomBox] = useState<Box | null>(null); // two-finger / wheel zoom (Nathan 2026-12-14); null = fit
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; mid0: { x: number; y: number }; f0: Point; b0: Box; ftPerPx: number; t0: number; ratio: number } | null>(null);
  const pinched = useRef(false);
  // Move mode + slide state. Hooks must stay above the early return below: when the first walls arrive
  // (an assessor sketch loaded, or the first wall drawn) the extra hook crashed the app to a white screen.
  const [moveMode, setMoveMode] = useState(false);
  const sliding = useRef<{ x: number; y: number; b0: Box; fpp: number } | null>(null);
  // One finger pressed on the empty drawing with a pin product or nothing picked: if it moves, it slides the drawing
  // instead of adding the product when it lifts (Nathan 2026-12-21: trying to move the drawing added the product again).
  const bgPress = useRef<{ x: number; y: number; b0: Box; fpp: number; id: number } | null>(null);

  const active = sections.find(s => s.id === activeId)!;
  const all = sections.filter(s => s.walls.length);
  const placed = all.map(s => ({ s, pts: placedVertices(s) }));
  const marks = numberedMarks(sections);
  const visMarks = marks.filter(m => (m.kind === 'text' ? !hide.text : !hide.marks));
  const texts = visMarks.filter(m => m.kind === 'text').map(m => ({ m, e: textExtent({ ...m, note: m.note?.trim() ? m.note : 'Text' }) }));
  const fitted = fitBox([...placed.flatMap(p => p.pts), ...placedVertices({ walls: [], origin: active.origin }), ...marks.flatMap(m => m.pts), ...texts.map(t => t.e.corner), ...pending],
    // Marks: room around the house for a deck, pool, fence or drain line off the back (Ricky 2026-12-22).
    mode === 'mark' ? 0.18 : 0.12, mode === 'mark' ? 8 : 4);
  const box: Box = (grab || box1) && frozen.current ? frozen.current : zoomBox ?? fitted; // keep the view still while dragging
  const walls = placed.map(p => p.pts); // marks lines snap to the house corners and walls too (Nathan 2026-12-14)
  /** Where a line being drawn ends: snapped onto a pier, line or wall, and kept square for beams and joists. */
  const lineEnd = (a: Point, p: Point) => {
    if (!straight) return snapPoint(p, marks, tol, walls);
    const q = straighten(a, snapPoint(p, marks, tol, walls)), raw = straighten(a, p);
    return Math.hypot(q.x - raw.x, q.y - raw.y) <= tol ? q : raw;
  };
  const tol = box.span / 30; // about an icon's width
  const fs = box.span / 22, sw = box.span / 150, r = box.span / 38;
  const order = [...placed.filter(p => p.s.id !== activeId), ...placed.filter(p => p.s.id === activeId)];
  // Lengths for every section at once so none overlap; the section being edited gets first pick of the spots.
  const dimsRev = labelLayout([...order].reverse().map(({ s, pts }) => ({ pts, size: s.id === activeId ? fs : fs * 0.8,
    name: (s.id !== activeId || mode === 'mark') && s.walls.length > 2 && !s.nameHidden ? s.label : undefined, nameSize: fs * 0.85 })));
  const dimsFor = (k: number) => dimsRev[order.length - 1 - k] ?? [];

  const toPt: ToPt = e => {
    const m = ref.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
  };
  if (toPtRef) toPtRef.current = toPt;
  const ftPerPx = () => { const m = ref.current?.getScreenCTM(); return m && m.a ? 1 / m.a : 0; };
  /** Zooms by k (under 1 = closer) keeping the point f under the same spot on screen, then slides by (dx, dy) px. */
  const zoomBy = (b: Box, f: Point, k: number, fpp: number, dx = 0, dy = 0): Box => {
    const kk = Math.min(Math.max(k, 0.08 * fitted.span / b.span), 3 * fitted.span / b.span); // between 12x in and 3x out of the fit
    return { x: f.x - (f.x - b.x) * kk - dx * fpp * kk, y: f.y - (f.y - b.y) * kk - dy * fpp * kk, w: b.w * kk, h: b.h * kk, span: b.span * kk };
  };
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = e => {
    const f = toPt(e), fpp = ftPerPx(); if (!f || !fpp) return;
    e.preventDefault();
    // touchpad two-finger slide moves the drawing; a mouse wheel or pinch zooms (John 2026-12-15)
    if (isPanWheel(e)) setZoomBox({ ...box, x: box.x + e.deltaX * fpp, y: box.y + e.deltaY * fpp });
    else setZoomBox(zoomBy(box, f, Math.pow(1.15, Math.max(-3, Math.min(3, e.deltaY / (e.ctrlKey ? 10 : 100)))), fpp));
  };
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const h = (e: WheelEvent) => wheel.current(e);
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  });

  if (active.walls.length < 1 && all.length === 0) return <div className="svg-empty">Add the first wall to start the drawing.</div>;

  const start = (g: Grab) => (e: PointerEvent<SVGElement>) => {
    if (mode === 'view' || pinched.current) return;
    held.current = false; stopHold();
    if (onHold && (g.type === 'mark' || g.type === 'whole')) {
      const at = { x: e.clientX, y: e.clientY }; holdAt.current = at;
      holdTimer.current = setTimeout(() => {
        holdTimer.current = null; held.current = true; justDragged.current = true;
        setGrab(null); setBox1(null); onHold(g.id, at);
      }, HOLD_MS);
    }
    bgPress.current = null; // pressed on a mark or corner: this press moves or selects it, not the drawing
    e.stopPropagation(); frozen.current = box; moved.current = false; downAt.current = toPt(e);
    try { ref.current?.setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
    // A line tool pressed on a pier, beam or line draws a new line from there (its end handles still move).
    if (g.type === 'whole' || g.type === 'section') { if (downAt.current) setGrab({ ...g, from: downAt.current }); return; }
    if (mode === 'mark' && placing === 'line' && g.type === 'mark' && g.idx === 0 && !pending.length && downAt.current && g.id !== selected
      && marks.find(m => m.id === g.id)?.kind !== lineKind) {
      const a = snapPoint(downAt.current, marks, tol, walls); setBox1({ a, b: a, line: true, fromMark: true }); return;
    }
    setGrab(g);
  };
  // Two fingers zoom and slide the drawing (Nathan 2026-12-14); they never place or move anything.
  const fingerDown = (e: PointerEvent<SVGSVGElement>) => {
    // Move mode, or the right / middle mouse button: slide the drawing (John 2026-12-15)
    if ((moveMode && fingers.current.size === 0) || e.button === 1 || e.button === 2) {
      e.stopPropagation(); try { ref.current?.setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
      sliding.current = { x: e.clientX, y: e.clientY, b0: box, fpp: ftPerPx() }; justDragged.current = true;
      return;
    }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 1 && mode === 'mark' && (placing === 'pin' || placing === 'none'))
      bgPress.current = { x: e.clientX, y: e.clientY, b0: box, fpp: ftPerPx(), id: e.pointerId };
    else bgPress.current = null;
    if (fingers.current.size < 2) return;
    e.stopPropagation(); try { ref.current?.setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
    const [a, b] = [...fingers.current.values()], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, f0 = toPt({ clientX: mid.x, clientY: mid.y });
    if (f0) pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid0: mid, f0, b0: box, ftPerPx: ftPerPx(), t0: Date.now(), ratio: 1 };
    pinched.current = true; justDragged.current = true; setGrab(null); setBox1(null); setLens(null); stopHold();
  };
  const fingerUp = (e: PointerEvent<SVGSVGElement>) => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size < 2) {
      if (pinch.current && isQuickPinch(pinch.current.t0, pinch.current.ratio)) setZoomBox(null); // quick pinch: whole drawing
      pinch.current = null;
    }
    if (!fingers.current.size && pinched.current) { pinched.current = false; justDragged.current = true; }
  };
  // Area tools: press on the drawing and drag to the opposite corner.
  const boxDown = (e: PointerEvent<SVGSVGElement>) => {
    if (mode !== 'mark' || placing === 'pin' || placing === 'none' || pending.length || grab || pinched.current) return;
    const p = toPt(e); if (!p) return;
    const a = placing === 'line' ? snapPoint(p, marks, tol, walls) : p;
    frozen.current = box; try { ref.current?.setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ } setBox1({ a, b: a, line: placing === 'line' });
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const sl = sliding.current;
    if (sl) { setZoomBox({ ...sl.b0, x: sl.b0.x - (e.clientX - sl.x) * sl.fpp, y: sl.b0.y - (e.clientY - sl.y) * sl.fpp }); return; }
    const bg = bgPress.current;
    if (bg && bg.id === e.pointerId && !grab && !rub.current && fingers.current.size === 1 && Math.hypot(e.clientX - bg.x, e.clientY - bg.y) > 10) {
      try { ref.current?.setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
      sliding.current = { x: bg.x, y: bg.y, b0: bg.b0, fpp: bg.fpp }; bgPress.current = null; justDragged.current = true;
      setZoomBox({ ...bg.b0, x: bg.b0.x - (e.clientX - bg.x) * bg.fpp, y: bg.b0.y - (e.clientY - bg.y) * bg.fpp });
      return;
    }
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pz = pinch.current;
    if (pz && fingers.current.size >= 2) {
      const [a, b] = [...fingers.current.values()], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pz.ratio = Math.hypot(a.x - b.x, a.y - b.y) / pz.d0;
      setZoomBox(zoomBy(pz.b0, pz.f0, pz.d0 / (Math.hypot(a.x - b.x, a.y - b.y) || 1), pz.ftPerPx, mid.x - pz.mid0.x, mid.y - pz.mid0.y));
      return;
    }
    if (pinched.current) return;
    const rb = rub.current;
    if (rb) { const p = toPt(e); if (p) { const b = rb.line ? lineEnd(rb.a, p) : p; setBox1({ ...rb, b }); lensFor(e, b); } return; }
    if (holdTimer.current && holdAt.current && Math.hypot(e.clientX - holdAt.current.x, e.clientY - holdAt.current.y) > 8) stopHold();
    if (!grab) return;
    const p = toPt(e); if (!p) return;
    if (holdTimer.current) return; // still might be a hold: don't nudge the mark yet
    moved.current = true;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    if (grab.type === 'whole') { const dx = p.x - grab.from.x, dy = p.y - grab.from.y; onMoveWhole?.(grab.id, grab.pts0.map(q => ({ x: r1(q.x + dx), y: r1(q.y + dy) }))); }
    else if (grab.type === 'section') onMoveSection?.(r1(p.x - grab.from.x), r1(p.y - grab.from.y));
    else if (grab.type === 'mark') onMove?.(grab.id, grab.idx, p); else if (grab.type === 'resize') onResize?.(grab.id, p); else onCorner?.(grab.idx, p);
    if (grab.type === 'mark' || grab.type === 'corner') lensFor(e, p);
  };
  const end = (e: PointerEvent<SVGSVGElement>) => {
    bgPress.current = null; setLens(null); stopHold();
    if (held.current) { held.current = false; fingers.current.delete(e.pointerId); return; }
    if (sliding.current) { sliding.current = null; justDragged.current = true; fingers.current.delete(e.pointerId); return; }
    fingerUp(e);
    if (pinched.current) return;
    if (rub.current) {
      if (e.type === 'pointercancel') { setBox1(null); return; } // the phone took the gesture: add nothing
      const { a, line, fromMark } = rub.current, q = toPt(e); setBox1(null);
      // where the finger came up is the end, even when the last moves were dropped on a busy phone
      const b = q ? (line ? lineEnd(a, q) : q) : rub.current.b;
      if (line) {
        if (Math.hypot(b.x - a.x, b.y - a.y) >= 1) { onLine?.(a, b); justDragged.current = true; }
        else if (fromMark) { onTap?.(a); justDragged.current = true; } // a tap on a pier or beam: the line's first point
        return; // a plain tap: the click handler places the first point
      }
      if (Math.abs(b.x - a.x) >= 0.5 && Math.abs(b.y - a.y) >= 0.5) { onBox?.(a, b); justDragged.current = true; }
      return;
    }
    if (!grab) return;
    if (!moved.current) {
      // Drawing a line: a tap on a pier, beam or line end puts the point there (Nathan 2026-12-11) instead of picking the mark.
      if (grab.type === 'mark' && placing === 'line' && downAt.current) onTap?.(snapPoint(downAt.current, marks, tol, walls));
      // Otherwise a tap on a mark or corner selects it
      else if (grab.type === 'mark' || grab.type === 'whole') onSelect?.(selected === grab.id ? null : grab.id); else if (grab.type === 'corner') onSelectCorner?.(selCorner === grab.idx ? null : grab.idx);
    }
    if (grab.type === 'section') onMoveSection?.(0, 0, true);
    justDragged.current = true; setGrab(null);
  };
  const click = (e: MouseEvent<SVGSVGElement>) => {
    if (justDragged.current) { justDragged.current = false; return; }
    if (mode !== 'mark') return;
    const p = toPt(e); if (!p) return;
    // Tyler 2026-12-15: a tap just beside a vent cover (or any icon) picks that one instead of adding another
    if (placing === 'pin' || placing === 'none') {
      const near = marks.filter(m => m.pts.length === 1 && m.kind !== 'text').map(m => ({ m, d: Math.hypot(m.pts[0].x - p.x, m.pts[0].y - p.y) }))
        .filter(x => x.d <= Math.max(r * 1.6, 22 * ftPerPx())).sort((a, b) => a.d - b.d)[0]; // about a fingertip
      if (near) { onSelect?.(selected === near.m.id ? null : near.m.id); return; }
    }
    onTap?.(placing === 'line' ? snapPoint(p, marks, tol, walls) : p);
  };

  const activeCorners = mode === 'shape' ? corners(active) : [];
  // Grab spots at least 44 points across (Apple's minimum) whatever the dot's drawn size (Nathan 2026-12-21).
  const hitR = Math.max(r * 0.7, 22 * (ftPerPx() || box.span / 400));
  const Hit = ({ x, y, onDown, onClick }: { x: number; y: number; onDown?: (e: PointerEvent<SVGElement>) => void; onClick?: (e: MouseEvent<SVGElement>) => void }) =>
    <circle cx={x} cy={y} r={hitR} fill="transparent" className="mark-handle" onPointerDown={onDown} onClick={onClick} />;
  const activePts = placedVertices(active);
  return (
    <div className="plan-wrap">
    <svg ref={ref} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} className={`footprint zoomable${mode !== 'view' ? ' marking' : ''}`} role="img" aria-label="Foundation drawing"
      onClick={click} onContextMenu={e => e.preventDefault()} onPointerDownCapture={fingerDown} onPointerDown={boxDown} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <defs>
        <pattern id="hatch" width={sw * 6} height={sw * 6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={sw * 6} stroke="#9ca3af" strokeWidth={sw} />
        </pattern>
      </defs>
      <g id={gid}>
      <GridScale box={box} sw={sw} fs={fs} />
      {order.map(({ s, pts }, k0) => {
        if (hide.others && s.id !== activeId) return null;
        const isActive = s.id === activeId, extra = s.areaType === 'porch' || (!s.includeInTotals && s.areaType !== 'attic');
        return (
          <g key={s.id} className={`${extra ? 'fp-extra' : ''} ${isActive ? '' : 'fp-other'}`}>
            {s.walls.length > 2 && <polygon points={pts.map(p => `${p.x},${p.y}`).join(' ')} className={`fp-fill${isActive && mode === 'shape' && onMoveSection ? ' mark-handle' : ''}`}
              onPointerDown={isActive && mode === 'shape' && onMoveSection ? start({ type: 'section', from: { x: 0, y: 0 } }) : undefined} />}
            {s.walls.map((_w, i) => {
              const a = pts[i], b = pts[i + 1];
              return (
                <g key={i}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="fp-wall" strokeWidth={sw} />
                </g>
              );
            })}
            {/* Exterior dimensions on every wall of every section (Nathan 2026-12-04) */}
            {!hide.lengths && dimsFor(k0).map((l, k) => <g key={`d${k}`} pointerEvents="none">{l.leader && <line x1={l.leader.x1} y1={l.leader.y1} x2={l.leader.x2} y2={l.leader.y2} className="fp-leader" strokeWidth={sw * 0.6} />}
              <text x={l.x} y={l.y} fontSize={l.h} textAnchor="middle" dominantBaseline="central" className="fp-label">{l.text}</text></g>)}
            {(!isActive || (mode === 'mark' && onNameTap)) && s.walls.length > 2 && !s.nameHidden && s.label && (() => {
              const cx = pts.reduce((t, p) => t + p.x, 0) / pts.length, cy = pts.reduce((t, p) => t + p.y, 0) / pts.length;
              // Mark mode: tap the name to make it text the rep can reword, resize and move (Nathan 2026-12-14).
              const tap = mode === 'mark' && onNameTap;
              return <text x={cx} y={cy} fontSize={fs * 0.85} textAnchor="middle" className={`fp-name${tap ? ' name-tap' : ''}`}
                onPointerDown={tap ? e => e.stopPropagation() : undefined}
                onClick={tap ? e => { e.stopPropagation(); onNameTap!(s.id, { x: cx - s.label!.length * fs * 0.85 * 0.31, y: cy }, fs * 0.85); } : undefined}>{s.label}</text>;
            })()}
          </g>
        );
      })}
      {mode !== 'shape' && <circle cx={active.origin?.x ?? 0} cy={active.origin?.y ?? 0} r={box.span / 80} className="fp-start" />}

      {/* Boxes first (hatched Inaccessible areas, pools, decks...), so products sit on top */}
      {visMarks.filter(m => kindInfo(m.kind).shape === 'area').map(m => {
        const k = kindInfo(m.kind), [a, b] = m.pts, x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        return (
          <g key={m.id} className={selected === m.id ? 'mark-selected' : undefined}>
            <rect x={x} y={y} width={w} height={h} fill={k.fill ?? 'url(#hatch)'} fillOpacity={k.fill ? 0.75 : 1} stroke={k.color} strokeWidth={sw}
              strokeDasharray={k.fill ? undefined : `${sw * 3} ${sw * 2}`}
              onPointerDown={mode === 'mark' ? start({ type: 'whole', id: m.id, from: { x: 0, y: 0 }, pts0: m.pts }) : undefined} />
            <text x={x + w / 2} y={y + h / 2} fontSize={fs * 0.8} textAnchor="middle" dominantBaseline="central" fill="#374151" pointerEvents="none">{k.fill ? k.label.replace(/ \/.*$/, '') : `Inaccessible ${Math.round(w * h)} sf`}</text>
            {mode === 'mark' && m.pts.map((q, i) => <g key={i}><Hit x={q.x} y={q.y} onDown={start({ type: 'mark', id: m.id, idx: i })} /><circle cx={q.x} cy={q.y} r={r * 0.6} fill="#fff" stroke="#6b7280" strokeWidth={sw} className="mark-handle" onPointerDown={start({ type: 'mark', id: m.id, idx: i })} /></g>)}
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
            <g><Hit x={e.corner.x} y={e.corner.y} onDown={start({ type: 'resize', id: m.id })} />
            <rect x={e.corner.x - r * 0.5} y={e.corner.y - r * 0.5} width={r} height={r} fill="#fff" stroke="#111827" strokeWidth={sw * 1.2}
              className="mark-handle text-resize" aria-label="Resize text" onPointerDown={start({ type: 'resize', id: m.id })} /></g>
          )}
        </g>
      ))}

      {(() => { const pl = visMarks.filter(m => !['area', 'text'].includes(kindInfo(m.kind).shape)), cw = crowdedLines(pl.map(m => ({ kind: m.kind, pts: kindInfo(m.kind).shape === 'line' ? m.pts : [] })));
        return pl.map((m, mi) => {
        const k = kindInfo(m.kind), p = m.pts[0];
        // Rows side by side (Repeat): small start dots, one letter per bunch, end handles only on the picked one (Nathan 2026-12-21).
        const thin = cw[mi].crowded && selected !== m.id;
        const isBeam = m.kind === 'beam';
        return (
          <g key={m.id} className={selected === m.id ? 'mark-selected' : undefined}>
            {m.pts.length > 1 && <polyline points={m.pts.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke={k.color}
              strokeWidth={sw * (isBeam ? 3 : m.kind === 'damaged_lumber' ? 2.4 : 1.6)} strokeDasharray={isBeam ? undefined : `${sw * 4} ${sw * 2}`} strokeLinecap="round"
              pointerEvents="none" />}
            {/* A wide invisible strip so a thin beam or joist line is easy to press (Nathan 2026-12-21). With nothing
                picked, or the same tool picked, pressing a line selects it (tap) or moves it (drag); another line tool
                pressed on it starts a new line there (joists off a beam). */}
            {m.pts.length > 1 && mode === 'mark' && <polyline points={m.pts.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="transparent" strokeWidth={r * 1.4} className="mark-handle"
              onPointerDown={start(placing === 'line' && lineKind !== m.kind && selected !== m.id ? { type: 'mark', id: m.id, idx: 0 } : { type: 'whole', id: m.id, from: { x: 0, y: 0 }, pts0: m.pts })} />}
            {mode === 'mark' && !thin && m.pts.slice(1).map((q, i) => (
              <g key={i}><Hit x={q.x} y={q.y} onDown={start({ type: 'mark', id: m.id, idx: i + 1 })} /><circle cx={q.x} cy={q.y} r={r * 0.55} fill="#fff" stroke={k.color} strokeWidth={sw} className="mark-handle" onPointerDown={start({ type: 'mark', id: m.id, idx: i + 1 })} /></g>
            ))}
            <g className={mode === 'mark' ? 'mark-handle' : undefined} onPointerDown={start({ type: 'mark', id: m.id, idx: 0 })}>
              {mode === 'mark' && !thin && <circle cx={p.x} cy={p.y} r={hitR} fill="transparent" />}
              {k.shape === 'line' && m.pts.length > 1
                ? <><circle cx={p.x} cy={p.y} r={r * (thin ? 0.22 : 0.6)} fill={k.color} stroke="#fff" strokeWidth={sw / 2} />
                  {m.n ? <text x={p.x + r * 0.9} y={p.y - r * 0.8} fontSize={r * 1.1} fill={k.color} fontWeight={700} pointerEvents="none">{m.n}</text> : null}</>
                : <MarkIcon kind={m.kind} x={p.x} y={p.y} r={r * (m.scale ?? 1)} n={m.n || undefined} sw={sw * (m.scale ?? 1)} />}
            </g>
            {k.shape === 'line' && k.letter && m.pts.length > 1 && (cw[mi].letter || selected === m.id) && (() => { const c = lineMid(m.pts); return (
              <g pointerEvents="none"><circle cx={c.x} cy={c.y} r={r * 0.7} fill={k.color} stroke="#fff" strokeWidth={sw / 2} />
                <text x={c.x} y={c.y} fontSize={r * 0.9} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700}>{k.letter}</text></g>); })()}
            {selected === m.id && <circle cx={p.x} cy={p.y} r={r * 1.5 * (k.shape === 'line' ? 1 : m.scale ?? 1)} fill="none" stroke="#111827" strokeWidth={sw} strokeDasharray={`${sw * 2} ${sw * 2}`} pointerEvents="none" />}
          </g>
        );
      }); })()}

      {ghosts.length > 0 && <g opacity={0.45} pointerEvents="none">{ghosts.map((g, i) => { const k = kindInfo(g.kind); return g.pts.length > 1
        ? <polyline key={i} points={g.pts.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke={k.color} strokeWidth={sw * (g.kind === 'beam' ? 3 : 1.6)} strokeLinecap="round" />
        : <MarkIcon key={i} kind={g.kind} x={g.pts[0].x} y={g.pts[0].y} r={r} sw={sw} />; })}</g>}
      {box1?.line && <line x1={box1.a.x} y1={box1.a.y} x2={box1.b.x} y2={box1.b.y} stroke="#111827" strokeWidth={sw * 1.4} strokeDasharray={`${sw * 2} ${sw * 2}`} pointerEvents="none" />}
      {box1 && !box1.line && <rect x={Math.min(box1.a.x, box1.b.x)} y={Math.min(box1.a.y, box1.b.y)} width={Math.abs(box1.b.x - box1.a.x)} height={Math.abs(box1.b.y - box1.a.y)}
        fill="url(#hatch)" fillOpacity={0.6} stroke="#111827" strokeWidth={sw} strokeDasharray={`${sw * 2} ${sw * 2}`} pointerEvents="none" />}
      {pending.length > 0 && <polyline points={pending.map(q => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#111827" strokeWidth={sw * 1.4} strokeDasharray={`${sw * 2} ${sw * 2}`} />}
      {pending.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={box.span / 90} fill="#111827" />)}

      {/* Shape editing: corner handles and "+" to add a corner mid-wall */}
      {mode === 'shape' && active.walls.map((_, i) => {
        const a = activePts[i], b = activePts[i + 1];
        if (!a || !b) return null;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        return (
          <g key={`add${i}`} className="mark-handle" onClick={e => { e.stopPropagation(); onAddCorner?.(i); }}>
            <circle cx={mx} cy={my} r={hitR * 0.8} fill="transparent" />
            <circle cx={mx} cy={my} r={r * 0.6} fill="#fff" stroke="#16a34a" strokeWidth={sw} />
            <text x={mx} y={my} fontSize={r} textAnchor="middle" dominantBaseline="central" fill="#16a34a" fontWeight={700} pointerEvents="none">+</text>
          </g>
        );
      })}
      {activeCorners.map((q, i) => <Hit key={`h${i}`} x={q.x} y={q.y} onDown={start({ type: 'corner', idx: i })} />)}
      {activeCorners.map((q, i) => (
        <circle key={`c${i}`} cx={q.x} cy={q.y} r={r * 0.75} fill={selCorner === i ? '#111827' : '#fff'} stroke="#111827" strokeWidth={sw * 1.2}
          className="mark-handle" onPointerDown={start({ type: 'corner', idx: i })} />
      ))}
      </g>
    </svg>
    {lens && <Lens target={gid} at={lens.at} finger={lens} box={lens} spanFt={Math.max(6, box.w / 3)} />}
    <div className="plan-tools">
      <button className={moveMode ? 'active' : undefined} onClick={() => setMoveMode(m => !m)} title="Drag to slide the drawing">✋ Move</button>
      {zoomBox && !grab && !box1 && <button onClick={() => setZoomBox(null)}>Fit drawing</button>}
    </div>
    </div>
  );
}
