// Reshaping a drawn section by its corners (Nathan 2026-12-04): press and drag any corner, add a corner in the
// middle of a wall, or remove one. Works on the corner points and turns them back into walls, so the lengths,
// sq ft and linear ft all follow. Points are in feet on the shared drawing (section origin included).
import { placedVertices, type Point, type Section, type Wall } from './footprint';

const r1 = (n: number) => Math.round(n * 1e4) / 1e4; // keep walls exact enough that the shape still closes
/** Corners snap to the nearest half foot. */
export const snapPt = (p: Point): Point => ({ x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 });

/** Walls joining the points in order. */
export function wallsFromPoints(pts: Point[]): Wall[] {
  const walls: Wall[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1].x - pts[i].x, dy = pts[i + 1].y - pts[i].y;
    const len = r1(Math.hypot(dx, dy));
    if (len <= 0) continue;
    const dir = r1(((Math.atan2(dy, dx) * 180) / Math.PI % 360 + 360) % 360) % 360;
    walls.push({ lengthFt: len, dirDeg: dir });
  }
  return walls;
}

const isClosed = (pts: Point[]) => pts.length > 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 0.5;

/** The corners a rep can grab: for a closed shape the last point is the first one again, so it is left out. */
export function corners(s: Pick<Section, 'walls' | 'origin'>): Point[] {
  const pts = placedVertices(s);
  return isClosed(pts) ? pts.slice(0, -1) : pts;
}

/** locks[k]: wall k of the new shape keeps its 🔒 (Nathan 2026-12-21). Dropped when a wall vanished (zero length). */
function fromPoints(s: Section, pts: Point[], closed: boolean, locks: boolean[] = []): Section {
  const all = closed ? [...pts, pts[0]] : pts;
  const origin = all[0];
  let walls = wallsFromPoints(all.map(p => ({ x: p.x - origin.x, y: p.y - origin.y })));
  if (walls.length === all.length - 1) walls = walls.map((w, k) => (locks[k] ? { ...w, locked: true } : w));
  // Measured overrides no longer match a reshaped drawing.
  return { ...s, origin: origin.x === 0 && origin.y === 0 ? (s.origin ? { x: 0, y: 0 } : s.origin) : origin,
    walls, overridePerimeterLf: null, overrideAreaSf: null };
}
const lockList = (s: Section) => s.walls.map(w => !!w.locked);

/** Where corner i can go when a wall beside it is locked: on the circle that keeps that wall's length. Both locked:
 *  it stays put. */
export function lockedSpot(s: Section, i: number, p: Point): Point {
  const pts = placedVertices(s), closed = isClosed(pts), cs = closed ? pts.slice(0, -1) : pts, n = cs.length;
  const before = i > 0 ? i - 1 : closed ? n - 1 : -1; // wall ending at corner i
  const after = i < n - 1 || closed ? i : -1;           // wall starting at corner i
  const lb = before >= 0 && s.walls[before]?.locked, la = after >= 0 && s.walls[after]?.locked;
  if (lb && la) return cs[i];
  const ring = (other: Point, len: number) => {
    const dx = p.x - other.x, dy = p.y - other.y, d = Math.hypot(dx, dy) || 1;
    return { x: other.x + (dx / d) * len, y: other.y + (dy / d) * len };
  };
  if (lb) return ring(cs[(i - 1 + n) % n], s.walls[before].lengthFt);
  if (la) return ring(cs[(i + 1) % n], s.walls[after].lengthFt);
  return snapPt(p);
}

/** Move corner i to p (snapped). */
export function moveCorner(s: Section, i: number, p: Point): Section {
  const pts = placedVertices(s), closed = isClosed(pts), cs = closed ? pts.slice(0, -1) : pts;
  if (i < 0 || i >= cs.length) return s;
  const next = cs.map((q, k) => (k === i ? lockedSpot(s, i, p) : q));
  return fromPoints(s, next, closed, lockList(s));
}

/** Add a corner in the middle of wall i (to make a bump-out). */
export function addCorner(s: Section, wall: number): Section {
  const pts = placedVertices(s), closed = isClosed(pts), cs = closed ? pts.slice(0, -1) : pts;
  if (wall < 0 || wall >= s.walls.length) return s;
  const a = pts[wall], b = pts[wall + 1];
  const mid = snapPt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const next = [...cs.slice(0, wall + 1), mid, ...cs.slice(wall + 1)];
  const old = lockList(s); // the split wall's two halves are new lengths: no lock
  return fromPoints(s, next, closed, [...old.slice(0, wall), false, false, ...old.slice(wall + 1)]);
}

/** Remove corner i (its two walls become one). Keeps at least three corners. */
export function removeCorner(s: Section, i: number): Section {
  const pts = placedVertices(s), closed = isClosed(pts), cs = closed ? pts.slice(0, -1) : pts;
  if (cs.length <= 3 || i < 0 || i >= cs.length) return s;
  const old = lockList(s), n = cs.length; // the two walls at corner i become one new wall: no lock
  const locks = old.filter((_, k) => k !== i).map((l, k) => (k === (i - 1 + n) % n || (i === 0 && k === n - 2) ? false : l));
  return fromPoints(s, cs.filter((_, k) => k !== i), closed, locks);
}
