// Drag-to-draw for the foundation footprint. The rep drags anywhere on the grid; the new wall starts at the end of
// the last wall, snaps to right angles (or 45° when turned on) and to whole feet. Tap a wall to type its exact length.
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import Lens from './Lens';
import LengthPad from './LengthPad';
import { HOLD_MS, isQuickPinch } from '../lib/gestures';
import { fitBox, vertices, type Point, type Wall } from '../lib/footprint';
import { labelLayout } from '../lib/crewMarks';

const GRID_FT = 5;
/** Smallest view (ft, average of across and down) so a rep can drag a 50-60 ft wall from the start (Nathan 2026-12-11). */
export const MIN_VIEW_FT = 80;
/** Pointer this close to an edge scrolls the view while dragging: a share of the canvas, at most EDGE_PX screen pixels
 *  (a landscape iPad's big canvas made the old 12% zone huge and the scroll race, Nathan 2026-12-15). */
const EDGE = 0.1, EDGE_PX = 48;
/** Edge scrolling eases in over this long, so brushing the edge doesn't send the wall flying. */
const EDGE_RAMP_MS = 600;

/** Where the view centers: on the drawing, but when the drawing is smaller than the minimum view its top-left sits
 *  near the view's top-left, so there is room to drag right and down (the usual way reps draw). */
export function viewFit(b: { x: number; y: number; w: number; h: number }, W: number, H: number) {
  // MIN_VIEW_FT is the view's average of width and height, so a wide, short canvas (sideways iPad) isn't zoomed far out
  // to show 80 ft of height, which made every small drag a huge wall (Nathan 2026-12-15).
  const px = Math.min(W / b.w, H / b.h, (W + H) / 2 / MIN_VIEW_FT);
  const vw = W / px, vh = H / px;
  const at = (lo: number, size: number, view: number) => lo - Math.min(view * 0.1, (view - size) / 2) + view / 2;
  return { cx: at(b.x, b.w, vw), cy: at(b.y, b.h, vh), px };
}

/** How walls snap while dragging (Nathan 2026-12-14 "drag/draw any direction"): square corners, 45s, or any angle. */
export type AngleMode = 'square' | '45' | 'any';
type Drag = { sx: number; sy: number; wall: Wall | null; onWall: number | null; from: Point | null; at: Point | null };
export type OtherShape = { id: string; label: string; pts: Point[]; extra: boolean };

const modeOf = (a: boolean | AngleMode): AngleMode => (a === true ? '45' : a === false ? 'square' : a);

export function snapWall(dxFt: number, dyFt: number, angle: boolean | AngleMode, stepFt = 1): Wall | null {
  const len = Math.hypot(dxFt, dyFt), mode = modeOf(angle);
  const raw = (Math.atan2(dyFt, dxFt) * 180) / Math.PI;
  if (mode === 'any') {
    // Whole degrees; within 4 degrees of a square or 45 it lands on it, so near-straight walls stay straight.
    const near45 = Math.round(raw / 45) * 45;
    const deg = Math.abs(raw - near45) <= 4 ? near45 : Math.round(raw);
    const lengthFt = Math.round(len / stepFt) * stepFt;
    return len < stepFt / 2 || lengthFt < stepFt ? null : { lengthFt, dirDeg: ((deg % 360) + 360) % 360 };
  }
  const step = mode === '45' ? 45 : 90;
  const dirDeg = ((Math.round(raw / step) * step) % 360 + 360) % 360;
  // project onto the snapped direction so the length matches what the finger shows
  const r = (dirDeg * Math.PI) / 180;
  const proj = dxFt * Math.cos(r) + dyFt * Math.sin(r);
  const lengthFt = Math.round(Math.max(proj, 0) / stepFt) * stepFt;
  return len < stepFt / 2 || lengthFt < stepFt ? null : { lengthFt, dirDeg };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/** A wheel event from a touchpad two-finger slide (move the drawing) rather than a mouse wheel or pinch (zoom). */
export const isPanWheel = (e: Pick<WheelEvent, 'ctrlKey' | 'deltaMode' | 'deltaX' | 'deltaY'>) =>
  !e.ctrlKey && e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < 50); // a mouse wheel notch is 100+
const endOf = (from: Point, w: Wall) => { const r = (w.dirDeg * Math.PI) / 180; return { x: from.x + w.lengthFt * Math.cos(r), y: from.y + w.lengthFt * Math.sin(r) }; };
function nearestOnSeg(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return { q: { x: a.x + dx * t, y: a.y + dy * t }, t, len: Math.sqrt(l2) };
}

/** Where a drag that starts away from the blue dot begins (Nathan 2026-12-14: draw off existing corners and walls):
 *  a corner within tol, else the nearest whole foot along a wall within tol. Null = carry on from the blue dot. */
export function branchPoint(p: Point, shapes: Point[][], tol: number): Point | null {
  let best: Point | null = null, d = tol;
  for (const pts of shapes) for (const c of pts) { const dc = Math.hypot(c.x - p.x, c.y - p.y); if (dc <= d) { d = dc; best = c; } }
  if (best) return { x: r1(best.x), y: r1(best.y) };
  d = tol;
  for (const pts of shapes) for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], { q, t, len } = nearestOnSeg(p, a, b), dq = Math.hypot(q.x - p.x, q.y - p.y);
    if (dq > d || !len) continue;
    const ft = Math.round(t * len), u = ft / len; // whole feet from the wall's corner
    d = dq; best = { x: r1(a.x + (b.x - a.x) * u), y: r1(a.y + (b.y - a.y) * u) };
  }
  return best;
}

/** Makes a dragged wall end exactly on a nearby corner or wall (Nathan 2026-12-14). Square and 45 modes only change
 *  the length, so the angle stays true; any-angle mode can aim the wall at a corner. */
export function snapEnd(from: Point, w: Wall, mode: AngleMode, shapes: Point[][], tol: number): { wall: Wall; at: Point | null } {
  const end = endOf(from, w), same = (c: Point) => Math.hypot(c.x - from.x, c.y - from.y) < 0.3;
  if (mode === 'any') {
    let best: Point | null = null, d = tol;
    for (const pts of shapes) for (const c of pts) { const dc = Math.hypot(c.x - end.x, c.y - end.y); if (!same(c) && dc <= d) { d = dc; best = c; } }
    if (!best) {
      d = tol * 0.7;
      for (const pts of shapes) for (let i = 0; i + 1 < pts.length; i++) {
        const { q } = nearestOnSeg(end, pts[i], pts[i + 1]), dq = Math.hypot(q.x - end.x, q.y - end.y);
        if (!same(q) && dq <= d) { d = dq; best = q; }
      }
    }
    if (!best) return { wall: w, at: null };
    const dx = best.x - from.x, dy = best.y - from.y;
    return { wall: { lengthFt: r1(Math.hypot(dx, dy)), dirDeg: r1((((Math.atan2(dy, dx) * 180) / Math.PI) % 360 + 360) % 360) }, at: best };
  }
  const rad = (w.dirDeg * Math.PI) / 180, ux = Math.cos(rad), uy = Math.sin(rad);
  let bestLen: number | null = null, d = tol;
  const consider = (along: number) => { if (along > 0.5 && Math.abs(along - w.lengthFt) <= d) { d = Math.abs(along - w.lengthFt); bestLen = along; } };
  for (const pts of shapes) {
    for (const c of pts) { // a corner straight ahead
      const vx = c.x - from.x, vy = c.y - from.y, along = vx * ux + vy * uy, off = Math.abs(vx * uy - vy * ux);
      if (off <= 0.6) consider(along);
    }
    for (let i = 0; i + 1 < pts.length; i++) { // where the wall would cross another wall
      const a = pts[i], b = pts[i + 1], ex = b.x - a.x, ey = b.y - a.y, den = ux * ey - uy * ex;
      if (Math.abs(den) < 1e-6) continue;
      const ax = a.x - from.x, ay = a.y - from.y, t = (ax * ey - ay * ex) / den, s = (ax * uy - ay * ux) / den;
      if (s >= -0.01 && s <= 1.01) consider(t);
    }
  }
  if (bestLen == null) return { wall: w, at: null };
  const wall = { lengthFt: r1(bestLen), dirDeg: w.dirDeg };
  const e = endOf(from, wall);
  return { wall, at: { x: r1(e.x), y: r1(e.y) } };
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

/** One tap with the Box tool drops a box this big (ft); the rep then types or drags the real lengths. */
export const TAP_BOX_FT = 20;

/** The box dragged from a to b: top-left corner and whole-foot width and height. Null when it is too thin to be one. */
export function boxFrom(a: Point, b: Point): { at: Point; w: number; h: number } | null {
  const w = Math.round(Math.abs(b.x - a.x)), h = Math.round(Math.abs(b.y - a.y));
  if (w < 1 || h < 1) return null;
  return { at: { x: b.x < a.x ? a.x - w : a.x, y: b.y < a.y ? a.y - h : a.y }, w, h };
}

export default function DragDraw({ walls, onChange, origin, others = [], onBranch, onUndo, canUndo, onRedo, canRedo, detached = false, box = false, onBox, hideLengths = false, hideOthers = false }: {
  walls: Wall[]; onChange: (w: Wall[]) => void; origin?: Point | null; others?: OtherShape[];
  /** A wall dragged off a corner or wall (not the blue dot): starts this section there, or a new section. */
  onBranch?: (start: Point, wall: Wall) => void;
  onUndo?: () => void; canUndo?: boolean; onRedo?: () => void; canRedo?: boolean;
  /** A detached garage or shed (Nathan 2026-12-21): it starts wherever the rep presses and never snaps onto the house. */
  detached?: boolean;
  /** Box tool (Nathan 2026-12-21): drag corner to corner for a whole rectangle; a tap drops a TAP_BOX_FT box. */
  box?: boolean; onBox?: (at: Point, w: number, h: number) => void;
  /** Show / hide switches (Nathan 2026-12-21). */
  hideLengths?: boolean; hideOthers?: boolean;
}) {
  const [boxDrag, setBoxDragState] = useState<{ a: Point; b: Point; moved: boolean; onWall: number | null } | null>(null);
  const boxNow = useRef<{ a: Point; b: Point; moved: boolean; onWall: number | null } | null>(null);
  const setBoxDrag = (v: typeof boxNow.current) => { boxNow.current = v; setBoxDragState(v); };
  const svgRef = useRef<SVGSVGElement>(null);
  const gid = 'dd' + useId().replace(/[^a-zA-Z0-9]/g, '');
  /** Finger spot (px in the canvas) while a touch or pencil drag runs, for the magnifier. */
  const [finger, setFinger] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const trackFinger = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' || fingers.current.size > 1) { setFinger(null); return; }
    const r = svgRef.current!.getBoundingClientRect();
    setFinger({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height });
  };
  const [zoom, setZoom] = useState(1); // 1 = the whole drawing fits with a margin (Nathan 2026-11-24)
  const [pan, setPan] = useState({ x: 0, y: 0 }); // ft the view has been slid by two fingers
  const [angle, setAngleState] = useState<AngleMode>(() => {
    try { const a = localStorage.getItem('talent.angle'); return a === '45' || a === 'any' ? a : 'square'; } catch { return 'square'; }
  });
  const setAngle = (a: AngleMode) => { setAngleState(a); try { localStorage.setItem('talent.angle', a); } catch { /* ignore */ } };
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragNow = useRef<Drag | null>(null); // the latest drag, even before React re-renders
  const setDrag = (d: Drag | null) => { dragNow.current = d; setDragState(d); };
  const [sel, setSel] = useState<number | null>(null);
  /** Touch and hold a wall (Nathan 2026-12-21): its menu at the finger (px in the drawing box). */
  const [wallMenu, setWallMenu] = useState<{ i: number; x: number; y: number; below: boolean } | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null), held = useRef(false), holdAt = useRef<{ x: number; y: number } | null>(null);
  const stopHold = () => { if (holdTimer.current) clearTimeout(holdTimer.current); holdTimer.current = null; };
  useEffect(() => stopHold, []);
  const [frozen, setFrozen] = useState<{ cx: number; cy: number; px: number } | null>(null); // keep the view still while dragging

  const o = origin ?? { x: 0, y: 0 };
  const pts = useMemo(() => vertices(walls).map(p => ({ x: p.x + o.x, y: p.y + o.y })), [walls, o.x, o.y]);
  const last = pts[pts.length - 1];
  // The canvas keeps a sensible height on any screen (at most 62% of the screen's height, so there is always page to
  // scroll past it on a sideways iPad) and the drawing's units follow its real shape.
  const [aspect, setAspect] = useState(300 / 340);
  useEffect(() => {
    const el = svgRef.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setAspect(r.height / r.width); });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const W = 340, H = Math.round(340 * aspect);
  const fit = useMemo(() => {
    return viewFit(fitBox([...pts, ...others.flatMap(x => x.pts)], 0.12, 6), W, H);
  }, [pts, others, H]);
  const shapes = useMemo(() => [...(walls.length ? [pts] : []), ...(detached ? [] : others.map(x => x.pts))], [pts, others, walls.length, detached]);
  const clampPx = (px: number) => Math.min(Math.max(px, 0.5), 40);
  const cx = frozen?.cx ?? fit.cx + pan.x, cy = frozen?.cy ?? fit.cy + pan.y;
  const pxPerFt = frozen?.px ?? clampPx(fit.px * zoom);
  const viewW = W / pxPerFt, viewH = H / pxPerFt;
  const vx = cx - viewW / 2, vy = cy - viewH / 2;
  const tolFt = 16 / pxPerFt; // about a fingertip

  const toFt = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: vx + ((e.clientX - r.left) / r.width) * viewW, y: vy + ((e.clientY - r.top) / r.height) * viewH };
  };
  /** The wall for a drag from (sx, sy) to p: snapped to the angle mode, then onto a nearby corner or wall. */
  const wallFor = (d: Drag, p: Point, a: AngleMode, px: number) => {
    const w = snapWall(p.x - d.sx, p.y - d.sy, a);
    if (!w) return { wall: null, at: null };
    return snapEnd(d.from ?? last, w, a, shapes, 16 / px);
  };

  // Scroll while dragging (Nathan 2026-12-11): with the finger near an edge the view slides that way and the wall
  // keeps growing, so a long wall never runs off the screen.
  const ptr = useRef<{ x: number; y: number } | null>(null);
  const live = useRef({ drag, frozen, angle, wallFor, H });
  live.current = { drag, frozen, angle, wallFor, H };
  const inZoneSince = useRef(0);
  const dragging = drag != null;
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const { frozen: f, angle: a, wallFor: wf, H: h } = live.current, d = dragNow.current, el = svgRef.current, q = ptr.current;
      if (!d || !f || !el || !q) return;
      const r = el.getBoundingClientRect();
      const fx = (q.x - r.left) / r.width, fy = (q.y - r.top) / r.height;
      // how far into the edge zone, 0..1 (past the edge counts as 1)
      const push = (px: number, size: number) => { const z = Math.min(EDGE * size, EDGE_PX); return px < z ? -Math.min(1, (z - px) / z) : px > size - z ? Math.min(1, (px - size + z) / z) : 0; };
      const dx = push(q.x - r.left, r.width), dy = push(q.y - r.top, r.height);
      if (!dx && !dy) { inZoneSince.current = 0; return; }
      const now = performance.now();
      if (!inZoneSince.current) inZoneSince.current = now;
      const ease = Math.min(1, (now - inZoneSince.current) / EDGE_RAMP_MS);
      const step = (W / f.px) * 0.006 * ease; // at most about half a percent of the view per frame
      const nf = { ...f, cx: f.cx + dx * step, cy: f.cy + dy * step };
      const vw = W / nf.px, vh = h / nf.px;
      const p = { x: nf.cx - vw / 2 + fx * vw, y: nf.cy - vh / 2 + fy * vh };
      setFrozen(nf);
      setDrag({ ...d, ...wf(d, p, a, nf.px) });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dragging]);

  // Two fingers zoom and slide the drawing; they never draw a wall (Nathan 2026-12-14).
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; px0: number; f0: Point; t0: number; ratio: number } | null>(null);
  const pinched = useRef(false); // until every finger is up, the finger left behind doesn't draw
  const spread = () => { const [a, b] = [...fingers.current.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; };
  const zoomAround = (screen: { x: number; y: number }, f0: Point, px: number) => {
    const r = svgRef.current!.getBoundingClientRect(), npx = clampPx(px);
    const fx = (screen.x - r.left) / r.width, fy = (screen.y - r.top) / r.height;
    setZoom(npx / fit.px);
    setPan({ x: f0.x - (fx - 0.5) * (W / npx) - fit.cx, y: f0.y - (fy - 0.5) * (H / npx) - fit.cy });
  };
  // On a computer (John 2026-12-15): a mouse wheel or a touchpad pinch zooms; two fingers sliding on a touchpad move the drawing.
  const wheelRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelRef.current = e => {
    e.preventDefault();
    if (isPanWheel(e)) { setPan(q => ({ x: q.x + e.deltaX / pxPerFt, y: q.y + e.deltaY / pxPerFt })); return; }
    zoomAround({ x: e.clientX, y: e.clientY }, toFt(e), pxPerFt * Math.pow(1.15, Math.max(-3, Math.min(3, -e.deltaY / (e.ctrlKey ? 10 : 100)))));
  };
  // Move mode, or the right / middle mouse button: dragging slides the drawing instead of drawing a wall.
  const [moveMode, setMoveMode] = useState(false);
  const sliding = useRef<{ x: number; y: number; pan: Point } | null>(null);
  useEffect(() => {
    const el = svgRef.current; if (!el) return;
    const h = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, []);

  const down = (e: RPointerEvent<SVGSVGElement>) => {
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
    if (fingers.current.size >= 2) {
      // second finger: drop the wall being drawn and zoom instead
      const { d, mid } = spread();
      pinch.current = { d0: d, px0: pxPerFt, f0: toFt({ clientX: mid.x, clientY: mid.y }), t0: Date.now(), ratio: 1 };
      pinched.current = true;
      if (frozen) { setPan({ x: frozen.cx - fit.cx, y: frozen.cy - fit.cy }); setZoom(frozen.px / fit.px); }
      setDrag(null); setBoxDrag(null); setFrozen(null); setFinger(null); stopHold();
      return;
    }
    if (pinched.current) return;
    if (moveMode || e.button === 1 || e.button === 2) {
      sliding.current = { x: e.clientX, y: e.clientY, pan: frozen ? { x: frozen.cx - fit.cx, y: frozen.cy - fit.cy } : pan };
      return;
    }
    if (box) {
      const p0 = toFt(e), a = branchPoint(p0, shapes, tolFt) ?? { x: Math.round(p0.x), y: Math.round(p0.y) };
      setFrozen({ cx, cy, px: pxPerFt }); const wl = (e.target as Element).closest('.dd-wall');
      setBoxDrag({ a, b: a, moved: false, onWall: wl ? Number(wl.getAttribute('data-i')) : null });
      return;
    }
    ptr.current = { x: e.clientX, y: e.clientY };
    // a tap on a wall selects it; a drag (even one starting on a wall) draws the next wall
    const wallEl = (e.target as Element).closest('.dd-wall');
    const p = toFt(e);
    // Off the blue dot, on a corner or a wall of a finished (or not started) shape: the new wall starts there.
    const nearDot = Math.hypot(p.x - last.x, p.y - last.y) <= tolFt * 1.5;
    const done = walls.length === 0 || (walls.length >= 3 && !closingWall(walls));
    // An empty added section starts wherever the rep presses (John 2026-12-15), on a nearby corner or wall if close.
    const anywhere = walls.length === 0 && (others.length > 0 || detached) && onBranch;
    // Pressed right on a wall (this section's or another's): start there even if this shape isn't closed yet
    // (Tyler 2026-12-17: "I'm only able to pull new walls off of corners").
    const onAWall = !!wallEl || !!(e.target as Element).closest('.dd-other-hit');
    const from = anywhere ? branchPoint(p, shapes, tolFt) ?? { x: Math.round(p.x), y: Math.round(p.y) }
      : !nearDot && (done || onAWall) && onBranch ? branchPoint(p, shapes, onAWall ? tolFt * 1.5 : tolFt) : null;
    setFrozen({ cx, cy, px: pxPerFt });
    setDrag({ sx: p.x, sy: p.y, wall: null, onWall: wallEl ? Number(wallEl.getAttribute('data-i')) : null, from, at: null });
    held.current = false; stopHold();
    if (wallEl) {
      const i = Number(wallEl.getAttribute('data-i')), r = svgRef.current!.getBoundingClientRect();
      holdAt.current = { x: e.clientX, y: e.clientY };
      const at = { x: e.clientX - r.left, y: e.clientY - r.top }, below = e.clientY < 280;
      holdTimer.current = setTimeout(() => {
        holdTimer.current = null; held.current = true;
        setDrag(null); setFrozen(null); setFinger(null); setWallMenu({ i, ...at, below });
      }, HOLD_MS);
    }
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && fingers.current.size >= 2) {
      const { d, mid } = spread();
      pinch.current.ratio = d / pinch.current.d0;
      zoomAround(mid, pinch.current.f0, pinch.current.px0 * pinch.current.ratio);
      return;
    }
    const sl = sliding.current;
    if (sl) { setPan({ x: sl.pan.x - (e.clientX - sl.x) / pxPerFt * (W / svgRef.current!.getBoundingClientRect().width), y: sl.pan.y - (e.clientY - sl.y) / pxPerFt * (W / svgRef.current!.getBoundingClientRect().width) }); return; }
    const bd = boxNow.current;
    if (bd) {
      const p = toFt(e), snapTo = branchPoint(p, shapes, tolFt);
      const b = snapTo ?? { x: bd.a.x + Math.round(p.x - bd.a.x), y: bd.a.y + Math.round(p.y - bd.a.y) };
      setBoxDrag({ ...bd, b, moved: bd.moved || Math.hypot(b.x - bd.a.x, b.y - bd.a.y) >= 1 });
      trackFinger(e);
      return;
    }
    ptr.current = { x: e.clientX, y: e.clientY };
    if (holdTimer.current && holdAt.current && Math.hypot(e.clientX - holdAt.current.x, e.clientY - holdAt.current.y) > 8) stopHold();
    const d = dragNow.current;
    if (!d) return;
    setDrag({ ...d, ...wallFor(d, toFt(e), angle, pxPerFt) });
    trackFinger(e);
  };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    fingers.current.delete(e.pointerId);
    setFinger(null); stopHold();
    if (held.current) { held.current = false; if (fingers.current.size === 0) pinched.current = false; return; }
    if (fingers.current.size < 2) {
      // Quick pinch (Procreate-style, Nathan 2026-12-21): a fast pinch in shows the whole drawing.
      if (pinch.current && isQuickPinch(pinch.current.t0, pinch.current.ratio)) { setZoom(1); setPan({ x: 0, y: 0 }); }
      pinch.current = null;
    }
    if (fingers.current.size === 0) pinched.current = false;
    if (sliding.current) { sliding.current = null; return; }
    const bd = boxNow.current;
    if (bd) {
      setBoxDrag(null); setFrozen(null);
      if (e.type === 'pointercancel' || pinched.current) return;
      const r = boxFrom(bd.a, bd.b);
      if (r) onBox?.(r.at, r.w, r.h);
      // A tap on a wall picks it (to type its length). A tap drops a ready-made box only in an empty section, so a
      // stray tap never adds a building (Nathan 2026-12-21: accidental taps kept adding things).
      else if (!bd.moved && bd.onWall != null) setSel(bd.onWall);
      else if (!bd.moved && !walls.length) onBox?.(bd.a, TAP_BOX_FT, TAP_BOX_FT);
      return;
    }
    const drag = dragNow.current;
    if (drag?.wall) {
      if (drag.from && onBranch) onBranch(drag.from, drag.wall);
      else onChange(addWall(walls, drag.wall));
      setSel(null);
    } else if (drag) setSel(drag.onWall);
    setDrag(null); setFrozen(null);
  };

  const start = drag?.from ?? last;
  // What the magnifier centers on: the wall's end, the box's far corner, or where the drag snapped.
  const lensAt = boxDrag?.moved ? boxDrag.b : drag?.wall ? endOf(drag.from ?? last, drag.wall) : null;
  const preview = drag?.wall ? endOf(start, drag.wall) : null;
  const close = closingWall(walls);
  const gridLines = [];
  for (let gx = Math.floor(vx / GRID_FT) * GRID_FT; gx <= vx + viewW; gx += GRID_FT) gridLines.push(<line key={`x${gx}`} x1={gx} y1={vy} x2={gx} y2={vy + viewH} className="dd-grid" />);
  for (let gy = Math.floor(vy / GRID_FT) * GRID_FT; gy <= vy + viewH; gy += GRID_FT) gridLines.push(<line key={`y${gy}`} x1={vx} y1={gy} x2={vx + viewW} y2={gy} className="dd-grid" />);
  const fs = 12 / pxPerFt, sw = 2.5 / pxPerFt;
  // This section's lengths, kept off each other and off the other buildings' names (Nathan 2026-12-21).
  const dims = labelLayout([{ pts, size: fs }, ...others.map(x => ({ pts: x.pts, size: fs, name: x.label, nameSize: fs }))])[0] ?? [];
  const zoomed = zoom !== 1 || pan.x !== 0 || pan.y !== 0;

  return (
    <div className="dragdraw">
      <svg ref={svgRef} viewBox={`${vx} ${vy} ${viewW} ${viewH}`} className={`dd-canvas${moveMode ? ' moving' : ''}`} onContextMenu={e => e.preventDefault()}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <g id={gid}>
        {gridLines}
        <text x={vx + 6 / pxPerFt} y={vy + viewH - 8 / pxPerFt} fontSize={11 / pxPerFt} className="fp-scale-text" pointerEvents="none">Grid squares are {GRID_FT} ft</text>
        {!hideOthers && others.map(x => (
          <g key={x.id} className={`fp-other ${x.extra ? 'fp-extra' : ''}`}>
            {x.pts.length > 3 && <polygon points={x.pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
            <polyline points={x.pts.map(p => `${p.x},${p.y}`).join(' ')} className="dd-other-hit" fill="none" stroke="transparent" strokeWidth={20 / pxPerFt} />
            <polyline points={x.pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-wall" fill="none" strokeWidth={sw} pointerEvents="none" />
          </g>
        ))}
        {/* Exterior dimensions on every wall (Nathan 2026-12-04) */}
        {walls.length > 2 && <polygon points={pts.map(p => `${p.x},${p.y}`).join(' ')} className="fp-fill" />}
        {walls.map((_w, i) => {
          const a = pts[i], b = pts[i + 1], dim = dims.find(d => d.i === i);
          return (
            <g key={i} className="dd-wall" data-i={i}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={20 / pxPerFt} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={sel === i ? 'fp-wall dd-sel' : 'fp-wall'} strokeWidth={sw} />
              {!hideLengths && dim?.leader && <line x1={dim.leader.x1} y1={dim.leader.y1} x2={dim.leader.x2} y2={dim.leader.y2} className="fp-leader" strokeWidth={sw * 0.4} pointerEvents="none" />}
              {!hideLengths && dim && <text x={dim.x} y={dim.y} fontSize={fs} textAnchor="middle" dominantBaseline="central" className="fp-label" pointerEvents="none">{dim.text}{walls[i].locked ? ' 🔒' : ''}</text>}
            </g>
          );
        })}
        {/* Other sections' names go over the shape being drawn so a new shape never hides them (Nathan 2026-12-21 video). */}
        {!hideOthers && others.map(x => x.pts.length > 3 && x.label ? <text key={`n${x.id}`} x={x.pts.reduce((t, p) => t + p.x, 0) / x.pts.length} y={x.pts.reduce((t, p) => t + p.y, 0) / x.pts.length} fontSize={fs} textAnchor="middle" className="fp-name" pointerEvents="none">{x.label}</text> : null)}
        {boxDrag && (() => { const r = boxFrom(boxDrag.a, boxDrag.b); return r ? (<g pointerEvents="none">
          <rect x={r.at.x} y={r.at.y} width={r.w} height={r.h} className="dd-box" strokeWidth={sw} />
          <text x={r.at.x + r.w / 2} y={r.at.y - fs * 0.6} fontSize={fs * 1.3} textAnchor="middle" className="dd-preview-label">{r.w}'</text>
          <text x={r.at.x + r.w + fs * 0.5} y={r.at.y + r.h / 2} fontSize={fs * 1.3} dominantBaseline="central" className="dd-preview-label">{r.h}'</text>
        </g>) : <circle cx={boxDrag.a.x} cy={boxDrag.a.y} r={7 / pxPerFt} className="dd-branch" />; })()}
        {drag?.from && <circle cx={drag.from.x} cy={drag.from.y} r={7 / pxPerFt} className="dd-branch" />}
        {preview && (<>
          <line x1={start.x} y1={start.y} x2={preview.x} y2={preview.y} className="dd-preview" strokeWidth={sw} />
          <text x={(start.x + preview.x) / 2} y={(start.y + preview.y) / 2} dy={-fs / 2} fontSize={fs * 1.3} textAnchor="middle" className="dd-preview-label">{drag!.wall!.lengthFt}'</text>
        </>)}
        {drag?.at && <circle cx={drag.at.x} cy={drag.at.y} r={9 / pxPerFt} className="dd-snap" strokeWidth={sw} />}
        <circle cx={o.x} cy={o.y} r={4 / pxPerFt} className="fp-start" />
        <circle cx={last.x} cy={last.y} r={6 / pxPerFt} className="dd-end" />
        </g>
      </svg>
      {wallMenu && walls[wallMenu.i] && (<>
        <div className="hold-scrim" onClick={() => setWallMenu(null)} />
        <div className={wallMenu.below ? 'hold-menu below' : 'hold-menu'} role="menu" style={{ left: wallMenu.x, top: wallMenu.y }}>
          <strong className="small">Wall {wallMenu.i + 1}: {walls[wallMenu.i].lengthFt}'</strong>
          <button role="menuitem" onClick={() => { setSel(wallMenu.i); setWallMenu(null); }}>Type length</button>
          <button role="menuitem" onClick={() => { const i = wallMenu.i; onChange(walls.map((w, k) => (k === i ? { ...w, locked: !w.locked } : w))); setWallMenu(null); }}>{walls[wallMenu.i].locked ? '🔓 Unlock length' : '🔒 Lock length'}</button>
          <button role="menuitem" className="danger" onClick={() => { const i = wallMenu.i; onChange(walls.filter((_, k) => k !== i)); setSel(null); setWallMenu(null); }}>Delete wall</button>
        </div>
      </>)}
      {finger && lensAt && <Lens target={gid} at={lensAt} finger={finger} box={{ w: finger.w, h: finger.h }} spanFt={Math.max(8, viewW / 3)} />}
      {box ? <p className="muted small">Box: press at one corner and drag to the opposite corner for a whole rectangle (whole feet; it starts on a nearby corner or wall). In an empty section one tap drops a {TAP_BOX_FT}' x {TAP_BOX_FT}' box. Tap a wall to type its real length, or use Edit shape to add corners for bump-outs. {walls.length ? 'This section already has walls, so a new box becomes its own section.' : ''}</p> :
      <p className="muted small">Drag anywhere to draw the next wall from the blue dot. Walls snap to {angle === 'any' ? 'any angle (whole degrees)' : angle === '45' ? '45°' : 'right angles'} and whole feet, and land right on a corner or wall you drag near (green ring). Press on any corner or wall and drag to start a new wall from that spot (a bump-out, porch, wall liner or the line between two halves of a duplex). {walls.length === 0 && detached ? ' Detached building: press where it sits on the lot (away from the house) and drag out its first wall.' : walls.length === 0 && others.length > 0 ? ' This section is empty: press where it starts and drag out its first wall.' : ''} Two fingers zoom and slide the drawing; on a computer, the mouse wheel zooms and ✋ Move (or the right mouse button) slides it. Tap a wall to type its exact length.</p>}
      <div className="row">
        <div className="chips angle-chips" role="group" aria-label="Wall angles">
          <button className={angle === 'square' ? 'opt active' : 'opt'} onClick={() => setAngle('square')}>Square</button>
          <button className={angle === '45' ? 'opt active' : 'opt'} onClick={() => setAngle('45')}>45°</button>
          <button className={angle === 'any' ? 'opt active' : 'opt'} onClick={() => setAngle('any')}>Any angle</button>
        </div>
        <button className={moveMode ? 'opt active' : 'opt'} onClick={() => setMoveMode(m => !m)} title="Drag to slide the drawing instead of drawing walls">✋ Move</button>
        <button onClick={() => setZoom(z => Math.min(z * 1.4, 6))}>Zoom in</button>
        <button onClick={() => setZoom(z => Math.max(z / 1.4, 0.3))}>Zoom out</button>
        {zoomed && <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Fit drawing</button>}
        <button onClick={() => { if (onUndo) onUndo(); else onChange(walls.slice(0, -1)); setSel(null); }} disabled={onUndo ? !canUndo : !walls.length}>↶ Undo</button>
        {onRedo && <button onClick={() => { onRedo(); setSel(null); }} disabled={!canRedo}>↷ Redo</button>}
        {close && <button className="primary" onClick={() => onChange([...walls, close])}>Close shape ({close.lengthFt}')</button>}
      </div>
      {sel != null && walls[sel] && (
        <LengthPad key={sel} label={`Wall ${sel + 1}`} value={walls[sel].lengthFt} locked={!!walls[sel].locked}
          onSet={n => onChange(walls.map((w, i) => (i === sel ? { ...w, lengthFt: n, locked: true } : w)))}
          onLock={l => onChange(walls.map((w, i) => (i === sel ? { ...w, locked: l } : w)))}
          onDelete={() => { onChange(walls.filter((_, i) => i !== sel)); setSel(null); }} onDone={() => setSel(null)} />
      )}
    </div>
  );
}
