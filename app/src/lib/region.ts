// Plain geometry for outlines drawn wall by wall: true area, inside tests and straight cuts, also when one outline
// touches or crosses itself (a house and its addition drawn in one go), where the usual area formula subtracts the
// addition instead of adding it (proposal #13 printed 644 sq ft for a 1,652 sq ft crawl space, Nathan 2026-12-24).
import type { Point } from './footprint';

/** A slice of the shape between y0 and y1: left and right edge at the top (y0) and at the bottom (y1). */
export type Slice = { y0: number; y1: number; l0: number; r0: number; l1: number; r1: number };
type Edge = { poly: number; dir: 1 | -1; a: Point; b: Point }; // a above b

const xAt = (e: Edge, y: number) => e.a.x + ((e.b.x - e.a.x) * (y - e.a.y)) / (e.b.y - e.a.y);

function edgesOf(polys: Point[][]): Edge[] {
  const out: Edge[] = [];
  polys.forEach((pts, poly) => pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    if (Math.abs(p.y - q.y) < 1e-9) return;
    out.push(p.y < q.y ? { poly, dir: 1, a: p, b: q } : { poly, dir: -1, a: q, b: p });
  }));
  return out;
}

/** Everything any of the outlines encloses, cut into slices. Ground covered twice counts once. */
export function slices(polys: Point[][]): Slice[] {
  const edges = edgesOf(polys), ys = new Set<number>();
  for (const e of edges) { ys.add(e.a.y); ys.add(e.b.y); }
  for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
    const p = edges[i], q = edges[j], kp = (p.b.x - p.a.x) / (p.b.y - p.a.y), kq = (q.b.x - q.a.x) / (q.b.y - q.a.y);
    if (Math.abs(kp - kq) < 1e-9) continue;
    const y = (q.a.x - kq * q.a.y - p.a.x + kp * p.a.y) / (kp - kq);
    if (y > Math.max(p.a.y, q.a.y) && y < Math.min(p.b.y, q.b.y)) ys.add(y);
  }
  const lines = [...ys].sort((a, b) => a - b), out: Slice[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    const y0 = lines[i], y1 = lines[i + 1], m = (y0 + y1) / 2;
    if (y1 - y0 < 1e-6) continue;
    const cut = edges.filter(e => e.a.y < m && e.b.y > m).sort((a, b) => xAt(a, m) - xAt(b, m));
    const wind = polys.map(() => 0);
    let left: Edge | null = null;
    for (const e of cut) {
      wind[e.poly] += e.dir;
      const inside = wind.some(w => w !== 0);
      if (inside && !left) left = e;
      else if (!inside && left) {
        const s = { y0, y1, l0: xAt(left, y0), r0: xAt(e, y0), l1: xAt(left, y1), r1: xAt(e, y1) };
        if (s.r0 - s.l0 + s.r1 - s.l1 > 1e-6) out.push(s);
        left = null;
      }
    }
  }
  return out;
}

export const regionArea = (polys: Point[][]) => slices(polys).reduce((t, s) => t + ((s.r0 - s.l0 + s.r1 - s.l1) / 2) * (s.y1 - s.y0), 0);

/** True when the point is inside any of the outlines. */
export function isInside(polys: Point[][], p: Point): boolean {
  return polys.some(pts => {
    let w = 0;
    for (const e of edgesOf([pts])) if (e.a.y <= p.y && e.b.y > p.y && xAt(e, p.y) < p.x) w += e.dir;
    return w !== 0;
  });
}

export type Span = [number, number];
/** The stretches of a straight line that lie inside the outlines: run 'y' is the line x = at, run 'x' is y = at. */
export function chords(polys: Point[][], run: 'x' | 'y', at: number): Span[] {
  const turned = run === 'x' ? polys : polys.map(ps => ps.map(p => ({ x: p.y, y: p.x })));
  const spans: Span[] = [];
  for (const pts of turned) {
    let w = 0, from = 0;
    for (const e of edgesOf([pts]).filter(e => e.a.y <= at && e.b.y > at).sort((a, b) => xAt(a, at) - xAt(b, at))) {
      const was = w; w += e.dir;
      if (!was && w) from = xAt(e, at); else if (was && !w) spans.push([from, xAt(e, at)]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out: Span[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], s[1]); else out.push([...s]);
  }
  return out;
}

/** What is left of the spans after taking some stretches out. */
export function without(spans: Span[], cuts: Span[]): Span[] {
  let out = spans;
  for (const [a, b] of cuts) out = out.flatMap(([p, q]): Span[] => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(s => s[1] - s[0] > 0.05) as Span[]));
  return out;
}

type Seg = { a: Point; b: Point };
/** Straight walls cut wherever they meet or cross each other. */
export function cutWalls(segs: Seg[]): Seg[] {
  const ends = segs.flatMap(s => [s.a, s.b]), out: Seg[] = [];
  for (const { a, b } of segs) {
    const L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, cuts = [0, L];
    for (const p of ends) { const t = (p.x - a.x) * ux + (p.y - a.y) * uy, off = Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux); if (off < 0.1 && t > 0.1 && t < L - 0.1) cuts.push(t); }
    for (const s of segs) { // walls that cross in the middle
      const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, den = ux * dy - uy * dx; if (Math.abs(den) < 1e-9) continue;
      const t = ((s.a.x - a.x) * dy - (s.a.y - a.y) * dx) / den, q = ((s.a.x - a.x) * uy - (s.a.y - a.y) * ux) / den;
      if (q > 0 && q < 1 && t > 0.1 && t < L - 0.1) cuts.push(t);
    }
    cuts.sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i + 1] - cuts[i] >= 0.05) out.push({ a: { x: a.x + ux * cuts[i], y: a.y + uy * cuts[i] }, b: { x: a.x + ux * cuts[i + 1], y: a.y + uy * cuts[i + 1] } });
  }
  return out;
}

const len = (s: Seg) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
const closestOn = (p: Point, s: Seg): Point => { const L = len(s), t = Math.max(0, Math.min(1, ((p.x - s.a.x) * (s.b.x - s.a.x) + (p.y - s.a.y) * (s.b.y - s.a.y)) / (L * L))); return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t }; };
const apart = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
const segsOf = (pts: Point[]): Seg[] => pts.slice(1).map((b, i) => ({ a: pts[i], b })).filter(s => len(s) > 0.05);
const TOUCH = 0.5;
/** How an outline ends: back at its start, against one of its own walls (an addition drawn on), or open. */
function ending(pts: Point[]): 'closed' | 'wall' | 'open' {
  const start = pts[0], end = pts[pts.length - 1], segs = segsOf(pts);
  if (apart(start, end) <= TOUCH) return 'closed';
  return segs.slice(0, -1).some(s => apart(end, closestOn(end, s)) < TOUCH) ? 'wall' : 'open';
}

/** The rooms an outline encloses, from its corners in the order drawn. An outline that ends against its own wall is
 *  already closed there, so no line is made up from its end back to its start (that added 13.5 sq ft to #19). */
export function rooms(pts: Point[]): Point[][] {
  if (pts.length < 4 || ending(pts) !== 'wall') return [pts];
  const end = pts[pts.length - 1], near = segsOf(pts).slice(0, -1).map(s => closestOn(end, s)).sort((p, q) => apart(p, end) - apart(q, end))[0];
  // Walk every face of the drawn lines, always turning as sharply as possible to one side.
  const node = new Map<string, Point>(), next = new Map<string, Set<string>>();
  const id = (p: Point) => { for (const [k, q] of node) if (apart(p, q) < 0.15) return k; const k = String(node.size); node.set(k, p); next.set(k, new Set()); return k; };
  for (const s of cutWalls(segsOf([...pts.slice(0, -1), near]))) { const a = id(s.a), b = id(s.b); if (a !== b) { next.get(a)!.add(b); next.get(b)!.add(a); } }
  const angle = (a: string, b: string) => { const p = node.get(a)!, q = node.get(b)!; return Math.atan2(q.y - p.y, q.x - p.x); };
  const done = new Set<string>(), out: Point[][] = [];
  for (const [from, tos] of next) for (const to of tos) {
    if (done.has(`${from}>${to}`)) continue;
    const face: Point[] = []; let a = from, b = to;
    while (!done.has(`${a}>${b}`)) {
      done.add(`${a}>${b}`); face.push(node.get(a)!);
      const back = angle(b, a), turn = (k: string) => { const t = (angle(b, k) - back + Math.PI * 4) % (Math.PI * 2); return t < 1e-6 ? Math.PI * 2 : t; };
      const go = [...next.get(b)!].sort((p, q) => turn(p) - turn(q))[0]; a = b; b = go;
    }
    const twice = face.reduce((t, p, i) => { const q = face[(i + 1) % face.length]; return t + p.x * q.y - q.x * p.y; }, 0);
    if (twice < -0.1) out.push(face); // inside faces come out one way round, the outside of the whole drawing the other
  }
  return out.length ? out : [pts];
}

/** Feet of drawn wall that are not on the outside of one outline: a wall between the house and an addition drawn in the
 *  same outline, or a stretch drawn over twice (#13 printed 222 lf for a 180 lf outside line). An open outline is left alone. */
export function innerWallLf(pts: Point[]): number {
  if (pts.length < 4 || ending(pts) === 'open') return 0;
  const inside = rooms(pts), seen: Point[] = []; let inner = 0;
  for (const s of cutWalls(segsOf(pts))) {
    const L = len(s), m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, nx = ((s.b.y - s.a.y) / L) * 0.2, ny = (-(s.b.x - s.a.x) / L) * 0.2;
    const again = seen.some(q => apart(q, m) < 0.1); seen.push(m);
    if (again || (isInside(inside, { x: m.x + nx, y: m.y + ny }) && isInside(inside, { x: m.x - nx, y: m.y - ny }))) inner += L;
  }
  return inner;
}
