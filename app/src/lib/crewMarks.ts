// Marks the rep puts on the drawing so the crew knows where to look (Nathan 2026-12-04): damage, repairs,
// drain lines, standing water, sump, dehumidifier, access, notes. Points are in feet on the shared drawing
// (same coordinates as placedVertices). Drain lines are lines (two or more points); everything else is a pin.
import { placedVertices, type Point, type Section } from './footprint';

export type MarkKind = 'damage' | 'repair' | 'joist' | 'drain' | 'water' | 'sump' | 'dehu' | 'access' | 'note';
/** Joists (Nathan 2026-12-04): how many and what lumber, e.g. 4 of 2x8x12. */
export type Mark = { id: string; kind: MarkKind; pts: Point[]; note?: string; count?: number | null; size?: string };

export const MARK_KINDS: { kind: MarkKind; label: string; color: string; line?: boolean }[] = [
  { kind: 'damage', label: 'Damage', color: '#c0392b' },
  { kind: 'repair', label: 'Repair here', color: '#d35400' },
  { kind: 'joist', label: 'Joists', color: '#92400e' },
  { kind: 'drain', label: 'Drain line', color: '#2563eb', line: true },
  { kind: 'water', label: 'Standing water', color: '#0891b2' },
  { kind: 'sump', label: 'Sump pump', color: '#1d4ed8' },
  { kind: 'dehu', label: 'Dehumidifier', color: '#7c3aed' },
  { kind: 'access', label: 'Access / door', color: '#15803d' },
  { kind: 'note', label: 'Note', color: '#475569' },
];
export const kindInfo = (k: MarkKind) => MARK_KINDS.find(m => m.kind === k) ?? MARK_KINDS[MARK_KINDS.length - 1];
export const isLineKind = (k: MarkKind) => !!kindInfo(k).line;
export const JOIST_SIZES = ['2x6x8', '2x6x10', '2x6x12', '2x8x10', '2x8x12', '2x8x14', '2x8x16', '2x10x12', '2x10x14', '2x10x16', '2x12x16'];
/** "4 x 2x8x12", "4 joists", "2x8x12" or "" */
export const joistText = (m: Pick<Mark, 'count' | 'size'>) => {
  const n = m.count && m.count > 0 ? m.count : null, size = (m.size ?? '').trim();
  return n && size ? `${n} x ${size}` : n ? `${n} joist${n === 1 ? '' : 's'}` : size;
};
/** Joists added up by size across the job, for the crew: "6 x 2x8x12, 2 x 2x10x14". */
export function joistTotals(marks: Pick<Mark, 'kind' | 'count' | 'size'>[]) {
  const by = new Map<string, number>();
  for (const m of marks) if (m.kind === 'joist' && m.count && m.count > 0) {
    const k = (m.size ?? '').trim() || 'size not set'; by.set(k, (by.get(k) ?? 0) + m.count);
  }
  return [...by.entries()].map(([size, n]) => `${n} x ${size}`).join(', ');
}

/** All marks in drawing order, numbered 1, 2, 3 for the crew legend. Unfinished lines (one point) are left out. */
export function numberedMarks(sections: Pick<Section, 'label' | 'marks'>[]) {
  const out: (Mark & { n: number; section: string })[] = [];
  for (const s of sections)
    for (const m of s.marks ?? []) if (m.pts.length >= (isLineKind(m.kind) ? 2 : 1)) out.push({ ...m, n: out.length + 1, section: s.label ?? '' });
  return out;
}

/** What the server needs to draw the crew map page: outlines plus numbered marks. Null when nothing is marked. */
export type CrewMap = {
  sections: { label: string; pts: Point[]; extra: boolean }[];
  marks: { n: number; kind: MarkKind; label: string; color: string; pts: Point[]; note: string; section: string }[];
  joists?: string;
};
export function crewMap(sections: Section[], isExtra: (s: Section) => boolean): CrewMap | null {
  if (!numberedMarks(sections).length) return null;
  return drawingMap(sections, isExtra, true);
}

/** The drawing for the customer's proposal (Nathan 2026-12-04): every section with its marks, labels only
 *  (crew notes and joist counts stay on the crew map). Null when nothing is drawn. */
export function proposalPlan(sections: Section[], isExtra: (s: Section) => boolean): CrewMap | null {
  if (!sections.some(s => s.walls.length)) return null;
  return drawingMap(sections, isExtra, false);
}

function drawingMap(sections: Section[], isExtra: (s: Section) => boolean, crew: boolean): CrewMap {
  const marks = numberedMarks(sections);
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    sections: sections.filter(s => s.walls.length).map(s => ({ label: s.label ?? '', pts: placedVertices(s).map(p => ({ x: r(p.x), y: r(p.y) })), extra: isExtra(s) })),
    marks: marks.map(m => ({ n: m.n, kind: m.kind, label: kindInfo(m.kind).label, color: kindInfo(m.kind).color,
      pts: m.pts.map(p => ({ x: r(p.x), y: r(p.y) })),
      note: crew ? [m.kind === 'joist' ? joistText(m) : '', (m.note ?? '').trim()].filter(Boolean).join(' - ') : '', section: m.section })),
    ...(crew ? { joists: joistTotals(marks) } : {}),
  };
}

/** Wall labels for a drawn outline: each wall's length in whole feet at its middle. */
export function wallLabels(pts: Point[]) {
  const out: { x: number; y: number; text: string }[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= 2) out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, text: `${Math.round(len)}'` });
  }
  return out;
}
