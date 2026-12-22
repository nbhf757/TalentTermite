// Crew map page for the materials list (Nathan 2026-12-04): the drawing outline with the rep's numbered marks
// (damage, repairs, drain lines...) and a legend, so the crew knows where to look. Pure layout, no pdf-lib, so the
// app's tests cover it; index.ts draws what this returns. Same shape as app/src/lib/crewMarks.ts CrewMap.
export type Pt = { x: number; y: number };
export type CrewMap = {
  sections: { label: string; pts: Pt[]; extra: boolean }[];
  // n: legend number for findings/notes (0 = a counted product); shape: pin | square | x | z (door) | line | area | text
  // | hammer (repair) | glyph (bold letter: T termite, S Sentricon) | burst (TD termite damage) | tree (Nathan 2026-12-11)
  // text (Nathan 2026-12-04): words the rep typed on the drawing; note = the words, size = letter height in feet, pts[0] = start of the first line
  marks: { n: number; kind: string; label: string; color: string; shape?: string; letter?: string; pts: Pt[]; note: string; section: string; size?: number; scale?: number }[];
  joists?: string;   // joists added up by size, e.g. "6 x 2x8x12, 2 x 2x10x14"
  counts?: string[]; // product counts, e.g. "23 piers", "12 x 6x6x8 beams"
};

/** Hex color to 0..1 rgb. */
export const rgbOf = (hex: string) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  return m ? { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 } : { r: 0.3, g: 0.3, b: 0.3 };
};

/** Lines of typed text and the corner it reaches (rough Helvetica width), same as the app's textExtent. */
export const textLines = (t: string) => t.replace(/\s+$/, '').split('\n').map(l => l.trimEnd());
export function textCorner(m: { pts: Pt[]; note: string; size?: number }) {
  const h = m.size ?? 1.5, lines = textLines(m.note);
  return { x: m.pts[0].x + Math.max(1, ...lines.map(l => l.length)) * h * 0.62, y: m.pts[0].y - h + h * (1.2 * lines.length - 0.2) };
}

/** Fit the drawing (feet, y down) into a PDF box (points, y up). Returns a mapper from feet to page points. */
export function fitter(map: CrewMap, box: { x: number; y: number; w: number; h: number }) {
  const all = [...map.sections.flatMap(s => s.pts), ...map.marks.flatMap(m => m.pts),
    ...map.marks.filter(m => m.shape === 'text' && m.pts.length).flatMap(m => [textCorner(m), { x: m.pts[0].x, y: m.pts[0].y - (m.size ?? 1.5) }])];
  if (!all.length) all.push({ x: 0, y: 0 });
  const xs = all.map(p => p.x), ys = all.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 10), spanY = Math.max(maxY - minY, 10);
  const scale = Math.min((box.w - 80) / spanX, (box.h - 50) / spanY);
  const ox = box.x + (box.w - spanX * scale) / 2, oy = box.y + box.h - (box.h - spanY * scale) / 2;
  return { scale, at: (p: Pt) => ({ x: ox + (p.x - minX) * scale, y: oy - (p.y - minY) * scale }),
    /** Page point back to feet (for the grid). */
    toFt: (q: { x: number; y: number }) => ({ x: minX + (q.x - ox) / scale, y: minY + (oy - q.y) / scale }) };
}

/** Same as the app's gridStep: grid square size in feet, about 8 to 16 squares across (Nathan 2026-12-04). */
export function gridStep(span: number) {
  for (const s of [1, 2, 5, 10, 20, 50]) if (span / s <= 16) return s;
  return 100;
}

/** Valid map from an untrusted payload. Caps sizes so a bad payload can't blow up the PDF. */
function cleanParts(m: CrewMap): CrewMap {
  const pt = (p: Pt) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0 });
  const str = (s: unknown, n: number) => String(s ?? '').slice(0, n);
  return {
    sections: (Array.isArray(m.sections) ? m.sections : []).slice(0, 20).map(s => ({ label: str(s.label, 40), extra: !!s.extra, pts: (s.pts ?? []).slice(0, 200).map(pt) })),
    marks: (Array.isArray(m.marks) ? m.marks : []).slice(0, 300).map(k => ({ n: Math.max(0, Math.floor(Number(k.n) || 0)), kind: str(k.kind, 20), label: str(k.label, 30), color: str(k.color, 7),
      shape: ['pin', 'square', 'x', 'z', 'line', 'area', 'text', 'hammer', 'glyph', 'burst', 'tree', 'vent'].includes(String(k.shape)) ? String(k.shape) : 'pin', letter: str(k.letter, 2),
      pts: (k.pts ?? []).slice(0, 50).map(pt), note: str(k.note, k.shape === 'text' ? 300 : 200), section: str(k.section, 40),
      ...(k.shape === 'text' ? { size: Math.min(12, Math.max(0.5, Number(k.size) || 1.5)) } : {}),
      ...(Number(k.scale) > 0 && Number(k.scale) !== 1 ? { scale: Math.min(3, Math.max(0.5, Number(k.scale))) } : {}) }))
      .filter(k => k.pts.length && (k.shape !== 'text' || k.note.trim())),
    counts: (Array.isArray(m.counts) ? m.counts : []).slice(0, 20).map(c => str(c, 80)),
    joists: str(m.joists, 200),
  };
}
/** Crew map: needs at least one mark. */
export function cleanMap(raw: unknown): CrewMap | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = cleanParts(raw as CrewMap);
  return c.marks.length ? c : null;
}
/** The drawing on the customer's proposal: needs at least one drawn section; marks optional. */
export function cleanPlan(raw: unknown): CrewMap | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = cleanParts(raw as CrewMap);
  return c.sections.some(s => s.pts.length > 1) ? c : null;
}

/** Feet and inches for a wall: 24' or 24' 6". */
export const ftIn = (len: number) => {
  const inches = Math.round(len * 12), ft = Math.floor(inches / 12), rem = inches % 12;
  return rem ? `${ft}' ${rem}"` : `${ft}'`;
};

/** Same as the app's wallLabels (app/src/lib/crewMarks.ts); keep in step. Exterior dimensions (Nathan 2026-12-04): every wall's length, set just outside the shape.
 *  x/y is the wall's middle; nx/ny is the unit direction pointing away from the inside. */
export function wallLabels(pts: Pt[]) {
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

/** Same as the app's placeLabels (app/src/lib/crewMarks.ts); keep in step.
 *  Wall lengths placed so no two overlap (Nathan 2026-12-21: "1420'" in his video, and lengths over the house name).
 *  Each shape's labels go just outside their wall, as labelAt does. A label that would touch one already placed, or an
 *  obstacle (a building's name), slides along its wall, then steps further out with a short leader line back to the
 *  wall. A wall two shapes share (same length, same spot) is labelled once. Units are the caller's (ft on screen, points
 *  on the PDF); `measure` gives a label's width and height at the shape's size. */
export type PlacedLabel = { i: number; x: number; y: number; w: number; h: number; text: string; leader: { x1: number; y1: number; x2: number; y2: number } | null };
export type LabelBox = { x: number; y: number; w: number; h: number };
export function placeLabels(
  shapes: { pts: Pt[]; size: number }[], measure: (text: string, size: number) => { w: number; h: number },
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

/** Outside details drawn as filled boxes (Nathan 2026-12-11); any other box is a hatched Inaccessible area. Same as app crewMarks fill. */
export const BOX_FILL: Record<string, { fill: string; label: string }> = {
  pool: { fill: '#bae6fd', label: 'Pool' }, deck: { fill: '#fde68a', label: 'Deck' },
  driveway: { fill: '#e5e7eb', label: 'Driveway / patio' }, shed: { fill: '#f5f5f4', label: 'Shed / building' },
};

/** Middle of a line by length (the J on joists). Same as app lineMid. */
export function lineMid(pts: Pt[]): Pt {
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

/** Same as the app's crowdedLines (app/src/lib/crewMarks.ts); keep in step.
 *  Lines of one kind lying side by side a short way apart (Repeat rows of joists, Nathan 2026-12-21: "thin it when
 *  overtop of each other"). For each mark: crowded = it has such a neighbour; letter = draw its letter circle (one per
 *  bunch, the middle line). Marks are given in order; points in ft. */
export function crowdedLines(marks: { kind: string; pts: Pt[] }[], gapFt = 2.6): { crowded: boolean; letter: boolean }[] {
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
