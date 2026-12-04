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

function fromPoints(s: Section, pts: Point[], closed: boolean): Section {
  const all = closed ? [...pts, pts[0]] : pts;
  const origin = all[0];
  // Measured overrides no longer match a reshaped drawing.
  return { ...s, origin: origin.x === 0 && origin.y === 0 ? (s.origin ? { x: 0, y: 0 } : s.origin) : origin,
    walls: wallsFromPoints(all.map(p => ({ x: p.x - origin.x, y: p.y - origin.y }))),
    overridePerimeterLf: null, overrideAreaSf: null };
}

/** Move corner i to p (snapped). */
export function moveCorner(s: Section, i: number, p: Point): Section {
  const pts = placedVertices(s), closed = isClosed(pts), cs = closed ? pts.slice(0, -1) : pts;
  if (i < 0 || i >= cs.length) return s;
  const next = cs.map((q, k) => (k === i ? snapPt(p) : q));
  return fromPoints(s, next, closed);
}

/** Add a corner in the middle of wall i (to make a bump-out). */
export function addCorner(s: Section, wall: number): Section {
  const pts = placedVertices(s), closed = isClosed(pts), cs = closed ? pts.slice(0, -1) : pts;
  if (wall < 0 || wall >= s.walls.length) return s;
  const a = pts[wall], b = pts[wall + 1];
  const mid = snapPt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const next = [...cs.slice(0, wall + 1), mid, ...cs.slice(wall + 1)];
  return fromPoints(s, next, closed);
}

/** Remove corner i (its two walls become one). Keeps at least three corners. */
export function removeCorner(s: Section, i: number): Section {
  const pts = placedVertices(s), closed = isClosed(pts), cs = closed ? pts.slice(0, -1) : pts;
  if (cs.length <= 3 || i < 0 || i >= cs.length) return s;
  return fromPoints(s, cs.filter((_, k) => k !== i), closed);
}
