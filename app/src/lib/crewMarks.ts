// Products and findings the rep puts on the drawing (Nathan 2026-12-04), ArcSite style: piers, beams, joists,
// hangers, dehu, sump, drain lines, damage, rot, water, access, notes, and exclusion areas. Points are in feet on
// the shared drawing (same coordinates as placedVertices).
//  - pins: one point (piers, dehu, findings...)
//  - lines: two or more points (beams, drain lines)
//  - areas: two points = opposite corners of a box: hatched Inaccessible area, or an outside detail (pool, deck...)
// Exclusion = rodent exclusion point (seal an entry point, screen a gable vent), drawn as a red X (Nathan 2026-12-04).
// Findings and notes get numbers for the legend; products are counted instead (e.g. "23 piers").
import { placedVertices, type Point, type Section } from './footprint';

/** Safeguard (Nathan 2026-12-04): a drawn crawl space needs its crawl space door on the drawing before the rep moves on.
 *  One door for the whole drawing (John Tessier 2026-12-15): added sections (bump-outs, additions) don't need their own. */
export function drawingProblems(sections: Pick<Section, 'label' | 'areaType' | 'walls' | 'marks'>[]): string[] {
  const crawl = sections.findIndex(s => s.areaType === 'crawlspace' && s.walls.length);
  const hasDoor = sections.some(s => (s.marks ?? []).some(m => m.kind === 'door' && m.pts.length));
  const first = sections[crawl];
  return (first && !hasDoor
    ? [`${(first.label ?? '').trim() || `Section ${crawl + 1}`}: add the crawl space door to the drawing (tap the Z Crawl space door button, then tap the wall).`] : [])
    .concat(sections.some(s => (s.marks ?? []).some(m => m.kind === 'damage' && !(m.size ?? '').trim()))
      ? ['Pick the type for each Damage mark: moisture or other.'] : [])
    .concat(sections.some(s => (s.marks ?? []).some(m => m.kind === 'damage' && m.size === 'Other' && !(m.note ?? '').trim()))
      ? ['Damage marked "Other" needs a note saying what it is.'] : []);
}

export type MarkKind =
  | 'pier' | 'beam' | 'joist' | 'hanger'
  | 'dehu' | 'sump' | 'drain' | 'vapor' | 'vent_cover' | 'insulation'
  | 'termite' | 'termite_damage' | 'sentricon'
  | 'exclusion' | 'screen_vent' | 'drip_edge' | 'siding_shield' | 'damage' | 'damaged_lumber' | 'rot' | 'water' | 'repair' | 'door' | 'access' | 'note'
  | 'area' | 'tree' | 'fence' | 'pool' | 'deck' | 'driveway' | 'shed'
  | 'text';
/** count/size: joists and beams, e.g. 4 of 2x8x12, or 3 of 6x6x8.
 *  Text on the drawing (Nathan 2026-12-04): note is the words, textFt the letter height in feet, pts[0] where the first line starts. */
export type Mark = { id: string; kind: MarkKind; pts: Point[]; note?: string; count?: number | null; size?: string; textFt?: number; scale?: number;
  /** Beams and joists: take the old one out, or add new lumber (a joist goes beside the old one). For the 3D view and the crew (Nathan 2026-12-24). */
  work?: 'replace' | 'add' };
export const WORK_CHOICES: Record<'beam' | 'joist', { id: 'replace' | 'add'; label: string }[]> = {
  beam: [{ id: 'replace', label: 'Replace the old beam' }, { id: 'add', label: 'Add a new beam' }],
  joist: [{ id: 'add', label: 'Add new beside the old one' }, { id: 'replace', label: 'Replace the old one' }],
};
/** Icon size (Nathan 2026-12-22, Tyler's feedback): 50% to 300% of normal, in 25% steps. Lines, boxes and text size their own way. */
export const ICON_SCALE_MIN = 0.5, ICON_SCALE_MAX = 3;
export const clampScale = (n: number) => Math.min(ICON_SCALE_MAX, Math.max(ICON_SCALE_MIN, Math.round(n * 4) / 4));
export const isIconMark = (m: Pick<Mark, 'kind' | 'pts'>) => !['line', 'area', 'text'].includes(kindInfo(m.kind).shape) || (kindInfo(m.kind).shape === 'line' && m.pts.length === 1);

// glyph: a bold letter with no circle (T termite evidence, S Sentricon); burst: letters in a red jagged circle (TD);
// hammer: repair; tree: outside detail (Nathan 2026-12-11); vent: a louvered vent cover (Nathan 2026-12-14).
export type Shape = 'pin' | 'square' | 'x' | 'z' | 'line' | 'area' | 'text' | 'hammer' | 'glyph' | 'burst' | 'tree' | 'vent';
export type Group = 'Structural' | 'Moisture' | 'Termite' | 'Exclusion' | 'Findings' | 'Areas' | 'Outside' | 'Text';
export const GROUPS: Group[] = ['Structural', 'Moisture', 'Termite', 'Exclusion', 'Findings', 'Areas', 'Outside', 'Text'];
export type KindInfo = {
  kind: MarkKind; label: string; plural: string; color: string; shape: Shape; group: Group;
  letter?: string;      // drawn on the icon (lines: in a circle at the middle of the line)
  small?: boolean;      // z: the size of the other icons (Other access) instead of the big crawl space door Z
  solid?: boolean;      // line: solid instead of dashed
  fill?: string;        // area: fill color (no fill = hatched, Inaccessible area)
  numbered?: boolean;   // gets a legend number (findings, notes)
  sized?: boolean;      // takes a count and lumber size
  sizes?: string[];
  sizeLabel?: string;   // e.g. Thickness for vapor barrier
  noCount?: boolean;    // size only, no count (vapor barrier)
  fixed?: boolean;      // pick from the list only (damage type)
};

/** Joist sizes the price book prices (ArcSite, Nathan 2026-12-04); the rep can type another. */
export const JOIST_SIZES = ['2x6x8', '2x8x8', '2x8x10', '2x8x12', '2x8x16', '2x10x8', '2x10x10', '2x10x12', '2x10x16', '2x12x12', '2x12x16'];
/** Vapor barrier thickness (Nathan 2026-12-04); the rep can type another. */
export const VAPOR_SIZES = ['10 mil', '45 mil'];
/** Crawl space insulation work at a spot (Ricky Schmitt 2026-12-28: often just damaged or hanging pieces). */
export const INSULATION_WORK = ['Replace damaged pieces', 'Remove', 'Install new'];
/** Damage must say what kind (Nathan 2026-12-04). */
/** What the damaged lumber is; the rep can type anything else. */
export const DAMAGED_LUMBER = ['Joist', 'Beam / girder', 'Sill plate', 'Band board', 'Subfloor', 'Post'];
export const DAMAGE_TYPES = ['Moisture damage', 'Other']; // termite damage has its own TD mark (Nathan 2026-12-11)
export const BEAM_SIZES = ['6x6x8', '4x6x8', 'Triple 2x8x8', '6x6x10', '6x6x12', 'Triple 2x10', 'Triple 2x12', 'LVL'];

export const MARK_KINDS: KindInfo[] = [
  { kind: 'pier', label: 'Pier', plural: 'piers', color: '#57534e', shape: 'square', group: 'Structural' },
  { kind: 'beam', label: 'Beam', plural: 'beams', color: '#dc2626', shape: 'line', solid: true, group: 'Structural', sized: true, sizes: BEAM_SIZES },
  // Joists: a line with a J in a circle at its middle (Nathan 2026-12-11). Older proposals have them as a single point.
  { kind: 'joist', label: 'Joists', plural: 'joists', color: '#2563eb', shape: 'line', solid: true, letter: 'J', group: 'Structural', sized: true, sizes: JOIST_SIZES },
  { kind: 'hanger', label: 'Joist hanger', plural: 'joist hangers', color: '#64748b', shape: 'pin', letter: 'H', group: 'Structural' },
  { kind: 'dehu', label: 'Dehumidifier', plural: 'dehumidifiers', color: '#7c3aed', shape: 'pin', letter: 'D', group: 'Moisture' },
  { kind: 'sump', label: 'Sump pump', plural: 'sump pumps', color: '#1d4ed8', shape: 'pin', letter: 'S', group: 'Moisture' },
  { kind: 'drain', label: 'Drain line', plural: 'drain lines', color: '#0284c7', shape: 'line', group: 'Moisture' },
  // Vent cover (Nathan 2026-12-14): drop one on each foundation vent that gets closed off; the count shows in the box.
  { kind: 'vent_cover', label: 'Vent cover', plural: 'vent covers', color: '#0f766e', shape: 'vent', group: 'Moisture' },
  { kind: 'insulation', label: 'Insulation', plural: 'insulation', color: '#ca8a04', shape: 'pin', letter: 'IN', group: 'Moisture', sized: true, noCount: true, sizeLabel: 'Work', sizes: INSULATION_WORK },
  { kind: 'vapor', label: 'Vapor barrier', plural: 'vapor barrier', color: '#0d9488', shape: 'pin', letter: 'V', group: 'Moisture', sized: true, noCount: true, sizeLabel: 'Thickness', sizes: VAPOR_SIZES },
  { kind: 'termite', label: 'Termite evidence', plural: 'termite evidence', color: '#7c2d12', shape: 'glyph', letter: 'T', group: 'Termite', numbered: true },
  { kind: 'termite_damage', label: 'Termite damage', plural: 'termite damage', color: '#dc2626', shape: 'burst', letter: 'TD', group: 'Termite', numbered: true },
  { kind: 'sentricon', label: 'Sentricon station', plural: 'Sentricon stations', color: '#15803d', shape: 'glyph', letter: 'S', group: 'Termite' },
  // Exclusion group (Bishop Pearce 2026-12-21): rodent entry X, plus screen vents and custom drip edge to quote.
  { kind: 'exclusion', label: 'Exclusion (rodent entry)', plural: 'exclusion points', color: '#dc2626', shape: 'x', group: 'Exclusion', numbered: true },
  { kind: 'screen_vent', label: 'Screen vent', plural: 'screen vents', color: '#dc2626', shape: 'vent', group: 'Exclusion' },
  { kind: 'drip_edge', label: 'Custom drip edge', plural: 'custom drip edge', color: '#b45309', shape: 'line', solid: true, letter: 'DE', group: 'Exclusion' },
  // Siding shield (Ricky Schmitt 2026-12-28, as in ArcSite): a solid line along the walls that get it, measured in feet.
  { kind: 'siding_shield', label: 'Siding shield', plural: 'siding shield', color: '#0e7490', shape: 'line', solid: true, letter: 'SS', group: 'Exclusion' },
  { kind: 'damage', label: 'Damage', plural: 'damage', color: '#c0392b', shape: 'pin', group: 'Findings', numbered: true, sized: true, noCount: true, fixed: true, sizeLabel: 'Type', sizes: DAMAGE_TYPES },
  // Damaged lumber (Tyler 2026-12-14): a red dashed line along the bad joist, beam or sill, numbered, with what it is.
  { kind: 'damaged_lumber', label: 'Damaged lumber', plural: 'damaged lumber', color: '#b91c1c', shape: 'line', group: 'Findings', numbered: true, sized: true, noCount: true, sizeLabel: 'What', sizes: DAMAGED_LUMBER },
  // A capital F on each spot instead of a number (Nathan 2026-12-15).
  { kind: 'rot', label: 'Wood rot / fungus', plural: 'wood rot', color: '#a16207', shape: 'pin', letter: 'F', group: 'Findings' },
  { kind: 'water', label: 'Standing water', plural: 'standing water', color: '#0891b2', shape: 'pin', letter: 'W', group: 'Findings', numbered: true },
  { kind: 'repair', label: 'Repair here', plural: 'repairs', color: '#d35400', shape: 'hammer', group: 'Findings', numbered: true },
  // Big bold "Z" like the paper drawings (Nathan 2026-12-11); no number, it is not a product either.
  { kind: 'door', label: 'Crawl space door', plural: 'crawl space doors', color: '#111111', shape: 'z', group: 'Findings' },
  { kind: 'access', label: 'Other access', plural: 'access', color: '#111111', shape: 'z', small: true, group: 'Findings', numbered: true },
  { kind: 'note', label: 'Note', plural: 'notes', color: '#475569', shape: 'pin', group: 'Findings', numbered: true },
  { kind: 'area', label: 'Inaccessible area', plural: 'inaccessible areas', color: '#6b7280', shape: 'area', group: 'Areas' },
  // Outside details (Nathan 2026-12-11): on the drawing only, never counted as products.
  { kind: 'tree', label: 'Tree', plural: 'trees', color: '#3f6212', shape: 'tree', group: 'Outside' },
  { kind: 'fence', label: 'Fence line', plural: 'fence lines', color: '#92400e', shape: 'line', group: 'Outside' },
  { kind: 'pool', label: 'Pool', plural: 'pools', color: '#0284c7', shape: 'area', fill: '#bae6fd', group: 'Outside' },
  { kind: 'deck', label: 'Deck', plural: 'decks', color: '#a16207', shape: 'area', fill: '#fde68a', group: 'Outside' },
  { kind: 'driveway', label: 'Driveway / patio', plural: 'driveways', color: '#6b7280', shape: 'area', fill: '#e5e7eb', group: 'Outside' },
  { kind: 'shed', label: 'Shed / building', plural: 'sheds', color: '#57534e', shape: 'area', fill: '#f5f5f4', group: 'Outside' },
  { kind: 'text', label: 'Type text', plural: 'text', color: '#111827', shape: 'text', group: 'Text' },
];

/** Text on the drawing: default letter height and the limits for resizing (feet). */
export const TEXT_FT = 1.5, TEXT_MIN_FT = 0.5, TEXT_MAX_FT = 12;
export const clampTextFt = (n: number) => Math.round(Math.min(TEXT_MAX_FT, Math.max(TEXT_MIN_FT, n)) * 10) / 10;
/** Lines of a text mark, and roughly how far it reaches (Helvetica-ish width), so the view and the PDF leave room for it. */
export const textLines = (t: string) => t.replace(/\s+$/, '').split('\n').map(l => l.trimEnd());
export function textExtent(m: Pick<Mark, 'pts' | 'note' | 'textFt'>) {
  const p = m.pts[0], h = m.textFt ?? TEXT_FT, lines = textLines(m.note ?? '');
  const w = Math.max(1, ...lines.map(l => l.length)) * h * 0.62;
  const tall = h * (1.2 * lines.length - 0.2);
  return { x: p.x, y: p.y - h, w, h: tall, corner: { x: p.x + w, y: p.y - h + tall } };
}
/** Letter height when the rep drags the resize handle to p (keeps the top-left corner still). */
export function textFtForHandle(m: Pick<Mark, 'pts' | 'note' | 'textFt'>, p: Point) {
  const lines = textLines(m.note ?? ''), longest = Math.max(1, ...lines.map(l => l.length));
  const top = m.pts[0].y - (m.textFt ?? TEXT_FT);
  const byW = (p.x - m.pts[0].x) / (longest * 0.62), byH = (p.y - top) / (1.2 * lines.length - 0.2);
  return clampTextFt(Math.max(byW, byH));
}
/** Moving the top-left as the size changes would jump the text; keep the top where it was. */
export const resizeText = (m: Pick<Mark, 'pts' | 'note' | 'textFt'>, ft: number): Pick<Mark, 'pts' | 'textFt'> => {
  const top = m.pts[0].y - (m.textFt ?? TEXT_FT), h = clampTextFt(ft);
  return { textFt: h, pts: [{ x: m.pts[0].x, y: Math.round((top + h) * 10) / 10 }] };
};
export const kindInfo = (k: MarkKind): KindInfo => MARK_KINDS.find(m => m.kind === k) ?? MARK_KINDS.find(m => m.kind === 'note')!;
export const isLineKind = (k: MarkKind) => kindInfo(k).shape === 'line';
/** Beams and joists run square to the house: only straight across or straight up and down (Nathan 2026-12-21). */
export const isStraightKind = (k: MarkKind | null | undefined) => k === 'beam' || k === 'joist';
/** Moves b so the line from a is straight across or straight up and down, whichever is closer. */
export function straighten(a: Point, b: Point): Point {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
}
/** Rows of copies (Nathan 2026-12-21, like ArcSite's Array): `count` more of the mark, each `spacingFt` further in
 *  direction `dirDeg` (0 right, 90 down, 180 left, 270 up). Joists at 16 in, piers every 8 ft along a beam. */
export function repeatMark<M extends Pick<Mark, 'kind' | 'pts'>>(m: M, count: number, spacingFt: number, dirDeg: number): M[] {
  const r = (dirDeg * Math.PI) / 180, ux = Math.round(Math.cos(r) * 1e9) / 1e9, uy = Math.round(Math.sin(r) * 1e9) / 1e9;
  const n = Math.max(0, Math.min(200, Math.floor(count)));
  return Array.from({ length: n }, (_, k) => ({ ...m, pts: m.pts.map(q => ({
    x: Math.round((q.x + ux * spacingFt * (k + 1)) * 100) / 100, y: Math.round((q.y + uy * spacingFt * (k + 1)) * 100) / 100 })) }));
}
/** The way rows of a line go by default: square to it (joists across a span), down or right. */
export const repeatDir = (m: Pick<Mark, 'pts'>) => m.pts.length > 1 && Math.abs(m.pts[1].x - m.pts[0].x) < Math.abs(m.pts[1].y - m.pts[0].y) ? 0 : 90;
/** Spacing choices for rows, in ft. */
export const REPEAT_SPACINGS: { label: string; ft: number }[] = [
  { label: '12 in', ft: 1 }, { label: '16 in', ft: 16 / 12 }, { label: '24 in', ft: 2 }, { label: '4 ft', ft: 4 }, { label: '6 ft', ft: 6 }, { label: '8 ft', ft: 8 },
];

/** Fill joists between a beam and the next parallel beam (Nathan 2026-12-21): joists run square to the beams, from one
 *  to the other, along the stretch where both beams run, spacingFt apart (first one half a space in). Only straight
 *  beams (across or up and down). Null when there is no parallel beam beside it. */
export function fillBetweenBeams(beam: Pick<Mark, 'pts'>, others: Pick<Mark, 'pts'>[], spacingFt: number): Point[][] | null {
  if (beam.pts.length < 2 || !(spacingFt > 0)) return null;
  const [a, b] = beam.pts, flat = Math.abs(b.y - a.y) < 0.01, tall = Math.abs(b.x - a.x) < 0.01;
  if (!flat && !tall) return null;
  // along = coordinate along the beams, across = the other one
  const along = (p: Point) => (flat ? p.x : p.y), across = (p: Point) => (flat ? p.y : p.x);
  const lo = Math.min(along(a), along(b)), hi = Math.max(along(a), along(b)), at = across(a);
  let best: { gap: number; to: number; lo: number; hi: number } | null = null;
  for (const o of others) {
    if (o.pts.length < 2 || o === beam) continue;
    const [c, d] = o.pts;
    if (flat ? Math.abs(d.y - c.y) >= 0.01 : Math.abs(d.x - c.x) >= 0.01) continue; // not parallel
    const olo = Math.max(lo, Math.min(along(c), along(d))), ohi = Math.min(hi, Math.max(along(c), along(d)));
    const gap = Math.abs(across(c) - at);
    if (ohi - olo < 1 || gap < 1) continue; // must overlap a foot and sit apart
    if (!best || gap < best.gap) best = { gap, to: across(c), lo: olo, hi: ohi };
  }
  if (!best) return null;
  const r2 = (n: number) => Math.round(n * 100) / 100, out: Point[][] = [];
  for (let t = best.lo + spacingFt / 2; t <= best.hi + 1e-6 && out.length < 200; t += spacingFt) {
    const p = (c: number) => (flat ? { x: r2(t), y: r2(c) } : { x: r2(c), y: r2(t) });
    out.push([p(at), p(best.to)]);
  }
  return out;
}

/** A copy of a mark set beside the original (Nathan 2026-12-21: duplicate a joist or beam line): a straight-across
 *  line moves down, an up-and-down line moves right, anything else moves down and right. */
export function duplicateMark<M extends Pick<Mark, 'kind' | 'pts'>>(m: M, gapFt = 2): M {
  const [a, b] = m.pts, flat = b && Math.abs(b.y - a.y) < 0.01, tall = b && Math.abs(b.x - a.x) < 0.01;
  const dx = flat ? 0 : gapFt, dy = tall ? 0 : gapFt;
  return { ...m, pts: m.pts.map(q => ({ x: Math.round((q.x + dx) * 10) / 10, y: Math.round((q.y + dy) * 10) / 10 })) };
}
export const isAreaKind = (k: MarkKind) => kindInfo(k).shape === 'area';
/** A mark is finished when it has enough points: lines need two, areas exactly two corners.
 *  Joists were a single point before they became lines (Nathan 2026-12-11), so one point still counts for them. */
export const isComplete = (m: Pick<Mark, 'kind' | 'pts'>) => m.pts.length >= ((isLineKind(m.kind) && m.kind !== 'joist') || isAreaKind(m.kind) ? 2 : 1);

/** Middle of a line by length, where its letter goes (the J on joists). */
export function lineMid(pts: Point[]): Point {
  if (pts.length < 2) return pts[0];
  const segs = pts.slice(1).map((b, i) => Math.hypot(b.x - pts[i].x, b.y - pts[i].y));
  let half = segs.reduce((t, l) => t + l, 0) / 2;
  for (let i = 0; i < segs.length; i++) {
    if (half <= segs[i] || i === segs.length - 1) {
      const t = segs[i] ? Math.min(1, half / segs[i]) : 0, a = pts[i], b = pts[i + 1];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    half -= segs[i];
  }
  return pts[0];
}

/** Nearest point on a line to p. */
function nearestOnLine(p: Point, pts: Point[]): Point {
  let best = pts[0], d = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const q = { x: a.x + dx * t, y: a.y + dy * t }, dq = Math.hypot(q.x - p.x, q.y - p.y);
    if (dq < d) { d = dq; best = q; }
  }
  return best;
}

/** Where a tap lands when drawing a line (Nathan 2026-12-11: beams rest on piers, joists end on beams):
 *  on a pier or other icon within tol, else on a line (or its end) within tol, else where it was tapped. */
export function snapPoint(p: Point, marks: Pick<Mark, 'kind' | 'pts'>[], tol: number, walls: Point[][] = []): Point {
  const r = (q: Point) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 });
  let best: Point | null = null, d = tol;
  for (const m of marks) {
    const sh = kindInfo(m.kind).shape;
    if (sh === 'area' || sh === 'text' || !m.pts.length) continue;
    if (sh !== 'line' || m.pts.length === 1) { const dq = Math.hypot(m.pts[0].x - p.x, m.pts[0].y - p.y); if (dq <= d) { d = dq; best = m.pts[0]; } }
  }
  if (best) return r(best);
  for (const m of marks) {
    if (kindInfo(m.kind).shape !== 'line' || m.pts.length < 2) continue;
    for (const e of [m.pts[0], m.pts[m.pts.length - 1]]) { const dq = Math.hypot(e.x - p.x, e.y - p.y); if (dq <= d) { d = dq; best = e; } }
  }
  if (best) return r(best);
  for (const m of marks) {
    if (kindInfo(m.kind).shape !== 'line' || m.pts.length < 2) continue;
    const q = nearestOnLine(p, m.pts), dq = Math.hypot(q.x - p.x, q.y - p.y);
    if (dq <= d) { d = dq; best = q; }
  }
  if (best) return r(best);
  // Then the house (Nathan 2026-12-14: draw off existing lines and corners): a wall corner, else a point on a wall.
  for (const w of walls) for (const c of w) { const dq = Math.hypot(c.x - p.x, c.y - p.y); if (dq <= d) { d = dq; best = c; } }
  if (best) return r(best);
  d = tol * 0.6;
  for (const w of walls) {
    if (w.length < 2) continue;
    const q = nearestOnLine(p, w), dq = Math.hypot(q.x - p.x, q.y - p.y);
    if (dq <= d) { d = dq; best = q; }
  }
  return best ? r(best) : p;
}

/** "4 x 2x8x12", "4 joists", "2x8x12" or "" */
export const joistText = (m: Pick<Mark, 'count' | 'size'>) => {
  const n = m.count && m.count > 0 ? m.count : null, size = (m.size ?? '').trim();
  return n && size ? `${n} x ${size}` : n ? `${n} joist${n === 1 ? '' : 's'}` : size;
};
const sizedText = (m: Pick<Mark, 'kind' | 'count' | 'size'>) => {
  const n = m.count && m.count > 0 ? m.count : null, size = (m.size ?? '').trim();
  if (m.kind === 'joist') return joistText(m);
  return n && size ? `${n} x ${size}` : n ? `${n}` : size;
};

/** Joists added up by size across the job, for the crew: "6 x 2x8x12, 2 x 2x10x14". */
/** How many of each woodwork item the drawing shows, by price-book name (Nathan 2026-12-15: the proposal says how many
 *  joists, and the same for all woodwork). Joist marks by size; damaged sill, band board, beam and subfloor by mark. */
export function woodCounts(sections: Pick<Section, 'label' | 'marks'>[]): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (name: string, n: number) => { out[name] = (out[name] ?? 0) + n; };
  for (const s of sections) for (const m of s.marks ?? []) {
    if (!isComplete(m)) continue;
    const size = (m.size ?? '').trim();
    if (m.kind === 'joist' && size && m.count && m.count > 0) add(`Floor Joist ${size}`, m.count);
    if (m.kind === 'damaged_lumber') {
      if (size === 'Sill plate') add('Sill Plate (under 8 ft)', 1);
      else if (size === 'Band board') add('Band Board (minimum 3 sections)', 1);
      else if (size === 'Beam / girder') add('Beam', 1);
      else if (size === 'Subfloor') add('Subfloor Section', 1);
    }
  }
  return out;
}

export function joistTotals(marks: Pick<Mark, 'kind' | 'count' | 'size'>[]) {
  const by = new Map<string, number>();
  for (const m of marks) if (m.kind === 'joist' && m.count && m.count > 0) {
    const k = (m.size ?? '').trim() || 'size not set'; by.set(k, (by.get(k) ?? 0) + m.count);
  }
  return [...by.entries()].map(([size, n]) => `${n} x ${size}`).join(', ');
}

/** Area of a hatched work-area box in sq ft. */
export const boxSf = (a: Point, b: Point) => Math.round(Math.abs(b.x - a.x) * Math.abs(b.y - a.y) * 100) / 100;
/** Running product counts for the drawing, like ArcSite's box: "23 piers", "12 x 6x6x8 beams", "36 x 2x8x16 joists". */
export function productCounts(sections: Pick<Section, 'marks'>[]): string[] {
  const all = sections.flatMap(s => s.marks ?? []).filter(isComplete);
  const out: string[] = [];
  for (const k of MARK_KINDS) {
    if (k.numbered || k.shape === 'text' || k.shape === 'z' || k.group === 'Outside') continue;
    const ms = all.filter(m => m.kind === k.kind);
    if (!ms.length) continue;
    if (k.kind === 'area') { out.push(`${ms.length} ${ms.length === 1 ? 'inaccessible area' : k.plural} (${Math.round(ms.reduce((t, m) => t + boxSf(m.pts[0], m.pts[1]), 0))} sq ft)`); continue; }
    if (k.kind === 'drip_edge' || k.kind === 'siding_shield') { // quoted by the foot (Bishop 2026-12-21, Ricky 2026-12-28)
      const ft = ms.reduce((t, m) => t + m.pts.slice(1).reduce((u, q, i) => u + Math.hypot(q.x - m.pts[i].x, q.y - m.pts[i].y), 0), 0);
      out.push(`${k.label} (${Math.round(ft)} ft)`); continue;
    }
    if (k.noCount) {
      const by = new Map<string, number>();
      for (const m of ms) { const size = (m.size ?? '').trim() || `${(k.sizeLabel ?? 'size').toLowerCase()} not set`; by.set(size, (by.get(size) ?? 0) + 1); }
      for (const [size] of by) out.push(`${k.label} (${size})`);
      continue;
    }
    if (k.sized) {
      const by = new Map<string, number>();
      for (const m of ms) { const size = (m.size ?? '').trim() || 'size not set'; by.set(size, (by.get(size) ?? 0) + (m.count && m.count > 0 ? m.count : k.kind === 'beam' ? 1 : 0)); }
      for (const [size, n] of by) out.push(n ? `${n} x ${size} ${k.plural}` : `${k.plural} (${size}): how many?`);
      continue;
    }
    out.push(`${ms.length} ${ms.length === 1 ? k.label.toLowerCase() : k.plural}`);
  }
  return out;
}

/** Every finished mark in drawing order; findings and notes are numbered 1, 2, 3 for the legend (others get 0). */
export function numberedMarks(sections: Pick<Section, 'label' | 'marks'>[]) {
  const out: (Mark & { n: number; section: string })[] = [];
  let n = 0;
  for (const s of sections)
    for (const m of s.marks ?? []) if (isComplete(m)) out.push({ ...m, n: kindInfo(m.kind).numbered ? ++n : 0, section: s.label ?? '' });
  return out;
}

/** What the server needs to draw the drawing: outlines plus marks. */
export type MapMark = { n: number; kind: MarkKind; label: string; color: string; shape: Shape; letter: string; pts: Point[]; note: string; section: string; size?: number; scale?: number };
export type CrewMap = {
  sections: { label: string; pts: Point[]; extra: boolean }[];
  marks: MapMark[];
  joists?: string;
  counts?: string[];
};

/** Crew map (materials list): null when nothing is marked. Notes, sizes and counts included. */
export function crewMap(sections: Section[], isExtra: (s: Section) => boolean): CrewMap | null {
  if (!numberedMarks(sections).some(m => m.kind !== 'text' || (m.note ?? '').trim())) return null;
  return drawingMap(sections, isExtra, true);
}

/** The drawing for the customer's proposal (Nathan 2026-12-04): every section with its marks. The rep's notes and
 *  typed text show too (Nathan 2026-12-04: helpful for the customer); joist totals stay on the crew map. Null when nothing is drawn. */
/** The crew's copy for CompanyCam (Nathan 2026-12-21): outline, lengths, every mark and note; null with no walls. */
export function crewDrawing(sections: Section[], isExtra: (s: Section) => boolean): CrewMap | null {
  if (!sections.some(s => s.walls.length)) return null;
  return drawingMap(sections, isExtra, true);
}

export function proposalPlan(sections: Section[], isExtra: (s: Section) => boolean): CrewMap | null {
  if (!sections.some(s => s.walls.length)) return null;
  return drawingMap(sections, isExtra, false);
}

function drawingMap(sections: Section[], isExtra: (s: Section) => boolean, crew: boolean): CrewMap {
  const marks = numberedMarks(sections).filter(m => m.kind !== 'text' || (m.note ?? '').trim());
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    // A name the rep turned into text (to move, resize or reword it, Nathan 2026-12-14) is drawn as that text instead.
    sections: sections.filter(s => s.walls.length).map(s => ({ label: s.nameHidden ? '' : s.label ?? '', pts: placedVertices(s).map(p => ({ x: r(p.x), y: r(p.y) })), extra: isExtra(s) })),
    marks: marks.map(m => {
      const k = kindInfo(m.kind);
      // Fixed choices (damage type) become the label: "Termite damage" rather than "Damage".
      const named = k.fixed && (m.size ?? '').trim() && m.size !== 'Other', sz = k.sized && !k.fixed ? sizedText(m) : '';
      if (k.shape === 'text') return { n: 0, kind: m.kind, label: '', color: k.color, shape: k.shape, letter: '', pts: [{ x: r(m.pts[0].x), y: r(m.pts[0].y) }],
        note: textLines(m.note ?? '').join('\n'), section: m.section, size: m.textFt ?? TEXT_FT };
      return { n: m.n, kind: m.kind, label: named ? m.size!.trim() : k.label, color: k.color, shape: k.shape, letter: k.letter ?? '',
        pts: m.pts.map(p => ({ x: r(p.x), y: r(p.y) })),
        note: [sz, isStraightKind(m.kind) && m.work ? (m.work === 'replace' ? 'replace' : 'add new') : '', (m.note ?? '').trim()].filter(Boolean).join(' - '),
        section: m.section, ...(m.scale && m.scale !== 1 && k.shape !== 'line' ? { scale: m.scale } : {}) };
    }),
    counts: productCounts(sections),
    ...(crew ? { joists: joistTotals(marks) } : {}),
  };
}

/** Grid behind the drawing (Nathan 2026-12-04): square size in feet, so there are about 8 to 16 squares across. */
export function gridStep(span: number) {
  for (const s of [1, 2, 5, 10, 20, 50]) if (span / s <= 16) return s;
  return 100;
}

/** Feet and inches for a wall: 24' or 24' 6". */
export const ftIn = (len: number) => {
  const inches = Math.round(len * 12), ft = Math.floor(inches / 12), rem = inches % 12;
  return rem ? `${ft}' ${rem}"` : `${ft}'`;
};

/** Exterior dimensions (Nathan 2026-12-04): every wall's length, set just outside the shape.
 *  x/y is the wall's middle; nx/ny is the unit direction pointing away from the inside. */
export function wallLabels(pts: Point[]) {
  let twice = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; twice += a.x * b.y - b.x * a.y; }
  const sign = twice >= 0 ? 1 : -1;
  const out: { i: number; x: number; y: number; nx: number; ny: number; text: string }[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len >= 0.5) out.push({ i, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, nx: sign * dy / len, ny: -sign * dx / len, text: ftIn(len) });
  }
  return out;
}

/** Where to centre a wall label of width w and height h so it sits gap outside the wall. */
export const labelAt = (l: { x: number; y: number; nx: number; ny: number }, w: number, h: number, gap: number) => {
  const d = gap + Math.abs(l.nx) * w / 2 + Math.abs(l.ny) * h / 2;
  return { x: l.x + l.nx * d, y: l.y + l.ny * d };
};

/** Wall lengths placed so no two overlap (Nathan 2026-12-21: "1420'" in his video, and lengths over the house name).
 *  Each shape's labels go just outside their wall, as labelAt does. A label that would touch one already placed, or an
 *  obstacle (a building's name), slides along its wall, then steps further out with a short leader line back to the
 *  wall. A wall two shapes share (same length, same spot) is labelled once. Units are the caller's (ft on screen, points
 *  on the PDF); `measure` gives a label's width and height at the shape's size. */
export type PlacedLabel = { i: number; x: number; y: number; w: number; h: number; text: string; leader: { x1: number; y1: number; x2: number; y2: number } | null };
export type LabelBox = { x: number; y: number; w: number; h: number };
export function placeLabels(
  shapes: { pts: Point[]; size: number }[], measure: (text: string, size: number) => { w: number; h: number },
  gapFrac = 0.3, obstacles: LabelBox[] = [],
): PlacedLabel[][] {
  const placed: LabelBox[] = [...obstacles];
  const seen: { x: number; y: number; text: string; h: number }[] = [];
  const hit = (b: LabelBox) => {
    let area = 0;
    for (const o of placed) {
      const ox = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x), oy = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
      if (ox > 0 && oy > 0) area += ox * oy;
    }
    return area;
  };
  return shapes.map(({ pts, size }) => {
    const out: PlacedLabel[] = [];
    for (const l of wallLabels(pts)) {
      const { w, h } = measure(l.text, size), gap = h * gapFrac;
      if (seen.some(s => s.text === l.text && Math.hypot(s.x - l.x, s.y - l.y) < Math.max(s.h, h))) continue; // shared wall
      seen.push({ x: l.x, y: l.y, text: l.text, h });
      const a = pts[l.i], b = pts[l.i + 1], len = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      const room = Math.max(0, len / 2 - (Math.abs(ux) * w + Math.abs(uy) * h) / 2); // how far it can slide and stay beside its wall
      const base = labelAt(l, w, h, gap), d0 = Math.hypot(base.x - l.x, base.y - l.y);
      const cands: { x: number; y: number; out: number; along: number }[] = [];
      for (const out of [0, 1.15, 2.3]) for (const t of [0, 0.5, -0.5, 1, -1]) {
        if (out === 0 || t === 0 || Math.abs(t) === 1) cands.push({ x: l.x + ux * t * room, y: l.y + uy * t * room, out, along: t * room });
      }
      let best: { c: LabelBox; area: number; out: number; along: number } | null = null;
      for (const c of cands) {
        const d = d0 + c.out * h, x = c.x + l.nx * d, y = c.y + l.ny * d, box = { x: x - w / 2, y: y - h / 2, w, h }, area = hit(box);
        if (!best || area < best.area - 1e-9) best = { c: box, area, out: c.out, along: c.along };
        if (area === 0) break;
      }
      const bx = best!.c;
      placed.push(bx);
      const cx = bx.x + w / 2, cy = bx.y + h / 2, foot = { x: l.x + ux * best!.along, y: l.y + uy * best!.along };
      const edge = d0 - Math.abs(l.nx) * w / 2 - Math.abs(l.ny) * h / 2 + best!.out * h; // label's near edge, from the wall
      out.push({ i: l.i, x: cx, y: cy, w, h, text: l.text,
        leader: best!.out > 0 ? { x1: foot.x, y1: foot.y, x2: foot.x + l.nx * edge, y2: foot.y + l.ny * edge } : null });
    }
    return out;
  });
}

/** Centre of a section's outline, where its name is written (same average the drawings use). */
export const nameAt = (pts: Point[]) => ({ x: pts.reduce((t, p) => t + p.x, 0) / pts.length, y: pts.reduce((t, p) => t + p.y, 0) / pts.length });

/** Wall lengths for the on-screen drawings, kept clear of each other and of the building names (Nathan 2026-12-21). */
export function labelLayout(shapes: { pts: Point[]; size: number; name?: string; nameSize?: number }[]): PlacedLabel[][] {
  const measure = (t: string, s: number) => ({ w: t.length * s * 0.55, h: s });
  const names = shapes.filter(s => s.name && s.pts.length > 3).map(s => {
    const c = nameAt(s.pts), ns = s.nameSize ?? s.size, w = s.name!.length * ns * 0.55;
    return { x: c.x - w / 2, y: c.y - ns * 0.8, w, h: ns };
  });
  return placeLabels(shapes, measure, 0.3, names);
}


/** Lines of one kind lying side by side a short way apart (Repeat rows of joists, Nathan 2026-12-21: "thin it when
 *  overtop of each other"). For each mark: crowded = it has such a neighbour; letter = draw its letter circle (one per
 *  bunch, the middle line). Marks are given in order; points in ft. */
export function crowdedLines(marks: { kind: string; pts: Point[] }[], gapFt = 2.6): { crowded: boolean; letter: boolean }[] {
  const parent = marks.map((_, i) => i), find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const info = marks.map(m => {
    if (m.pts.length < 2) return null;
    const a = m.pts[0], b = m.pts[m.pts.length - 1], len = Math.hypot(b.x - a.x, b.y - a.y);
    return len < 0.5 ? null : { a, ux: (b.x - a.x) / len, uy: (b.y - a.y) / len, len };
  });
  for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
    const p = info[i], q = info[j];
    if (!p || !q || marks[i].kind !== marks[j].kind || Math.abs(p.ux * q.uy - p.uy * q.ux) > 0.05) continue;
    const dx = q.a.x - p.a.x, dy = q.a.y - p.a.y, off = Math.abs(dx * p.uy - dy * p.ux), along = dx * p.ux + dy * p.uy;
    const s0 = along, s1 = along + q.len * (q.ux * p.ux + q.uy * p.uy);
    if (off <= gapFt && Math.max(s0, s1) > 0.5 && Math.min(s0, s1) < p.len - 0.5) parent[find(j)] = find(i);
  }
  const groups = new Map<number, number[]>();
  marks.forEach((_, i) => { if (info[i]) { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), i]); } });
  const out = marks.map(() => ({ crowded: false, letter: true }));
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const p = info[g[0]]!, side = (i: number) => (info[i]!.a.x - p.a.x) * p.uy - (info[i]!.a.y - p.a.y) * p.ux;
    const sorted = [...g].sort((x, y) => side(x) - side(y)), mid = sorted[Math.floor((sorted.length - 1) / 2)];
    for (const i of g) out[i] = { crowded: true, letter: i === mid };
  }
  return out;
}
