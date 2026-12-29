// Footprint math for the drawing tool.
// A section is drawn wall by wall: each wall has a length (ft) and a direction.
// Direction is in degrees on screen: 0 = right, 90 = down, 180 = left, 270 = up.

import type { Mark } from './crewMarks';
import { innerWallLf, regionArea, rooms } from './region';

/** locked: the rep typed this length (Nathan 2026-12-21, magicplan-style), so reshaping keeps it. */
export type Wall = { lengthFt: number; dirDeg: number; locked?: boolean };
export type Point = { x: number; y: number };

export type AreaType = 'crawlspace' | 'basement' | 'slab' | 'attic' | 'porch' | 'other';

export type Section = {
  id: string;
  label?: string;
  areaType: AreaType;
  includeInTotals: boolean;
  walls: Wall[];
  overridePerimeterLf?: number | null;
  overrideAreaSf?: number | null;
  overrideReason?: string | null;
  /** Counts toward the exterior perimeter (termite treatment, outside drains). Default: included non-attic sections. */
  exterior?: boolean;
  /** Feet of this section's wall that touch the house (an attached garage or stoop). Not part of the outside line. */
  sharedWallLf?: number | null;
  /** sharedWallLf was measured from the drawing (Ricky 2026-12-22), not typed by the rep, so it follows the drawing. */
  sharedAuto?: boolean;
  /** A building that doesn't touch the house: detached garage, shed, workshop (Nathan 2026-12-21). It is drawn where it
   *  sits on the lot, shares no wall with the house and never snaps onto the house. */
  detached?: boolean;
  /** Where this section's first corner sits on the main drawing, in ft from the main house's first corner.
   *  Set for a garage/porch read from a sketch so it shows in place; null = drawn on its own at (0,0). */
  origin?: Point | null;
  /** Crew marks placed while this section was being edited (feet, on the shared drawing). */
  marks?: Mark[];
  /** The rep turned the section's name on the drawing into a text mark (Nathan 2026-12-14), so it is not drawn again. */
  nameHidden?: boolean;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Corner points, starting at (0,0). The last point is where the last wall ends. */
/** Corner points on the shared drawing (the section's origin added). */
export function placedVertices(s: Pick<Section, 'walls' | 'origin'>): Point[] {
  const o = s.origin ?? { x: 0, y: 0 };
  return vertices(s.walls).map(p => ({ x: p.x + o.x, y: p.y + o.y }));
}

/** Feet of this section's walls that lie along another attached section's walls (Ricky 2026-12-22: an addition drawn
 *  against the house shares that wall, so it must not count twice toward the outside line). Detached ones share none. */
export function touchingLf(s: Pick<Section, 'id' | 'walls' | 'origin' | 'detached'>, all: Pick<Section, 'id' | 'walls' | 'origin' | 'detached'>[], tolFt = 0.3): number {
  if (s.detached || !s.walls.length) return 0;
  const edges = (x: Pick<Section, 'walls' | 'origin'>) => { const v = placedVertices(x); return v.slice(1).map((b, i) => [v[i], b] as const); };
  const mine = edges(s), theirs = all.filter(o => o.id !== s.id && !o.detached && o.walls.length).flatMap(edges);
  let total = 0;
  for (const [a, b] of mine) {
    const len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 0.5) continue;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    const spans: [number, number][] = [];
    for (const [c, d] of theirs) {
      // both ends of the other wall within tol of this wall's line
      const off = (q: Point) => Math.abs((q.x - a.x) * uy - (q.y - a.y) * ux);
      if (off(c) > tolFt || off(d) > tolFt) continue;
      const t1 = (c.x - a.x) * ux + (c.y - a.y) * uy, t2 = (d.x - a.x) * ux + (d.y - a.y) * uy;
      const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(len, Math.max(t1, t2));
      if (hi - lo > 0.1) spans.push([lo, hi]);
    }
    spans.sort((p, q) => p[0] - q[0]);
    let end = -1;
    for (const [lo, hi] of spans) { if (hi <= end) continue; total += hi - Math.max(lo, end); end = hi; }
  }
  return round2(total);
}

/** View box (in ft) that fits all the points with a margin around them. */
export function fitBox(pts: Point[], marginFrac = 0.12, minMarginFt = 4) {
  if (!pts.length) pts = [{ x: 0, y: 0 }];
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 10);
  const pad = Math.max(span * marginFrac, minMarginFt);
  return { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad, span };
}

export function vertices(walls: Wall[]): Point[] {
  const pts: Point[] = [{ x: 0, y: 0 }];
  let x = 0;
  let y = 0;
  for (const w of walls) {
    const r = (w.dirDeg * Math.PI) / 180;
    x += w.lengthFt * Math.cos(r);
    y += w.lengthFt * Math.sin(r);
    // Clean floating noise so 90-degree walls land on whole numbers.
    pts.push({ x: Math.abs(x) < 1e-9 ? 0 : x, y: Math.abs(y) < 1e-9 ? 0 : y });
  }
  return pts;
}

/** Sum of wall lengths = linear feet of foundation wall. */
export function perimeterLf(walls: Wall[]): number {
  return round2(walls.reduce((s, w) => s + Math.max(0, w.lengthFt), 0));
}

/** Distance (ft) between where the last wall ends and the starting corner. 0 = closed. */
export function closureGapFt(walls: Wall[]): number {
  const pts = vertices(walls);
  const end = pts[pts.length - 1];
  return round2(Math.hypot(end.x, end.y));
}

/** Enclosed area (sq ft); an open shape is closed straight back to the start. A house and addition drawn as one outline
 *  that comes back on itself counts both parts (the shoelace formula alone would subtract one, Nathan 2026-12-24). */
export function areaSf(walls: Wall[]): number {
  const pts = vertices(walls);
  if (pts.length < 3) return 0;
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    twice += a.x * b.y - b.x * a.y;
  }
  const shoelace = Math.abs(twice) / 2, covered = regionArea(rooms(pts));
  return round2(Math.abs(covered - shoelace) < 0.05 ? shoelace : covered);
}

/** Snap a direction to the nearest 90 degrees (the default while drawing). */
export function snap90(dirDeg: number): number {
  return (((Math.round(dirDeg / 90) * 90) % 360) + 360) % 360;
}

/** Turn helper for the "walk the walls" input: next direction after turning left or right. */
export function turn(dirDeg: number, side: 'left' | 'right', degrees = 90): number {
  const d = side === 'right' ? dirDeg + degrees : dirDeg - degrees;
  return ((d % 360) + 360) % 360;
}

export type SectionResult = {
  calcPerimeterLf: number;
  calcAreaSf: number;
  closureGapFt: number;
  isClosed: boolean;
  perimeterLf: number; // what pricing uses: the override when set, else calculated
  areaSf: number;
  overridden: boolean;
  overridePct: number | null; // largest % difference between override and calculated
};

/** Gap under this many feet counts as closed (tape-measure rounding). */
export const CLOSE_TOLERANCE_FT = 0.5;

export function computeSection(s: Section): SectionResult {
  const calcPerimeterLf = perimeterLf(s.walls);
  const calcAreaSf = areaSf(s.walls);
  const gap = closureGapFt(s.walls);
  const pOver = s.overridePerimeterLf ?? null;
  const aOver = s.overrideAreaSf ?? null;
  const pct = (over: number | null, calc: number) =>
    over == null || calc === 0 ? null : Math.abs(over - calc) / calc * 100;
  const pcts = [pct(pOver, calcPerimeterLf), pct(aOver, calcAreaSf)].filter((v): v is number => v != null);
  return {
    calcPerimeterLf,
    calcAreaSf,
    closureGapFt: gap,
    isClosed: gap <= CLOSE_TOLERANCE_FT,
    perimeterLf: pOver ?? calcPerimeterLf,
    areaSf: aOver ?? calcAreaSf,
    overridden: pOver != null || aOver != null,
    overridePct: pcts.length ? round2(Math.max(...pcts)) : null,
  };
}

export type Totals = {
  perimeterLf: number; // foundation / crawl space wall LF (included non-attic sections)
  interiorSf: number;  // crawl/basement/slab/other interior sq ft
  atticSf: number;
  exteriorLf: number;  // outside line of the building, incl. attached garage/porch/stoop the rep counted
  /** Count of each woodwork item marked on the drawing, by price-book name (joists by size etc.). */
  counts?: Record<string, number>;
  /** interiorSf split by the sections' area type, so a slab home isn't called a crawl space (Ricky Schmitt 2026-12-28). */
  interiorByType?: Partial<Record<AreaType, number>>;
};

const AREA_WORDS: Partial<Record<AreaType, string>> = { crawlspace: 'crawlspace', basement: 'basement', slab: 'slab', porch: 'porch', other: 'other area' };
/** "Measured: 180 lf exterior perimeter, 160 lf foundation wall, 824 sq ft slab." Areas are named by what the rep drew. */
export function measuredText(t: Totals): string {
  const by = Object.entries(t.interiorByType ?? {}).filter(([, v]) => (v ?? 0) > 0) as [AreaType, number][];
  const inside = by.length ? by.map(([k, v]) => `${round2(v)} sq ft ${AREA_WORDS[k] ?? k}`).join(', ') : `${t.interiorSf} sq ft crawlspace`;
  return `Measured: ${t.exteriorLf} lf exterior perimeter, ${t.perimeterLf} lf foundation wall, ${inside}${t.atticSf ? `, ${t.atticSf} sq ft attic` : ''}.`;
}

/** Whether a section counts toward the exterior perimeter. */
export function countsExterior(s: Section): boolean {
  return s.exterior ?? (s.includeInTotals && s.areaType !== 'attic');
}

/** A section's share of the exterior perimeter: its walls, minus the stretch it shares with the house (on both sides). */
export function exteriorLf(s: Section): number {
  if (!countsExterior(s) || s.areaType === 'attic') return 0;
  // An addition drawn in the same outline: the wall between it and the house is not outside. A typed override stands.
  const p = computeSection(s).perimeterLf - (s.overridePerimeterLf == null ? innerWallLf(vertices(s.walls)) : 0);
  return round2(Math.max(0, p - 2 * (s.detached ? 0 : Math.max(0, s.sharedWallLf ?? 0))));
}

/** Where a new detached building starts on the drawing: to the right of everything drawn so far, with a yard between
 *  (whole 5 ft, so it lines up with the grid). The rep can draw it anywhere else or slide it in Edit shape. */
export const DETACHED_GAP_FT = 15;
export function detachedSpot(sections: Pick<Section, 'walls' | 'origin'>[]): Point {
  const pts = sections.filter(s => s.walls.length).flatMap(placedVertices);
  if (!pts.length) return { x: 0, y: 0 };
  const maxX = Math.max(...pts.map(p => p.x)), minY = Math.min(...pts.map(p => p.y));
  return { x: Math.ceil((maxX + DETACHED_GAP_FT) / 5) * 5, y: Math.round(minY / 5) * 5 };
}

/** Totals that feed pricing quantities (qty_source perimeter_lf / interior_sf / attic_sf / exterior_lf). */
export function totals(sections: Section[]): Totals {
  let perimeter = 0;
  let interior = 0;
  let attic = 0;
  let exterior = 0;
  const byType: Partial<Record<AreaType, number>> = {};
  for (const s of sections) {
    exterior += exteriorLf(s);
    if (!s.includeInTotals) continue;
    const r = computeSection(s);
    if (s.areaType === 'attic') {
      attic += r.areaSf;
    } else {
      perimeter += r.perimeterLf;
      interior += r.areaSf;
      byType[s.areaType] = (byType[s.areaType] ?? 0) + r.areaSf;
    }
  }
  return { perimeterLf: round2(perimeter), interiorSf: round2(interior), atticSf: round2(attic), exteriorLf: round2(exterior), interiorByType: byType };
}

/** Flag for the manager when a rep's override is far from the drawing. */
export const OVERRIDE_FLAG_PCT = 15;
export function needsOverrideReview(r: SectionResult): boolean {
  return r.overridePct != null && r.overridePct > OVERRIDE_FLAG_PCT;
}
