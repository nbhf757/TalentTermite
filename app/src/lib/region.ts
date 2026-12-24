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
