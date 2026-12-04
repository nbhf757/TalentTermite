// Marks the rep puts on the drawing so the crew knows where to look (Nathan 2026-12-04): damage, repairs,
// drain lines, standing water, sump, dehumidifier, access, notes. Points are in feet on the shared drawing
// (same coordinates as placedVertices). Drain lines are lines (two or more points); everything else is a pin.
import { placedVertices, type Point, type Section } from './footprint';

export type MarkKind = 'damage' | 'repair' | 'drain' | 'water' | 'sump' | 'dehu' | 'access' | 'note';
export type Mark = { id: string; kind: MarkKind; pts: Point[]; note?: string };

export const MARK_KINDS: { kind: MarkKind; label: string; color: string; line?: boolean }[] = [
  { kind: 'damage', label: 'Damage', color: '#c0392b' },
  { kind: 'repair', label: 'Repair here', color: '#d35400' },
  { kind: 'drain', label: 'Drain line', color: '#2563eb', line: true },
  { kind: 'water', label: 'Standing water', color: '#0891b2' },
  { kind: 'sump', label: 'Sump pump', color: '#1d4ed8' },
  { kind: 'dehu', label: 'Dehumidifier', color: '#7c3aed' },
  { kind: 'access', label: 'Access / door', color: '#15803d' },
  { kind: 'note', label: 'Note', color: '#475569' },
];
export const kindInfo = (k: MarkKind) => MARK_KINDS.find(m => m.kind === k) ?? MARK_KINDS[MARK_KINDS.length - 1];
export const isLineKind = (k: MarkKind) => !!kindInfo(k).line;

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
};
export function crewMap(sections: Section[], isExtra: (s: Section) => boolean): CrewMap | null {
  const marks = numberedMarks(sections);
  if (!marks.length) return null;
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    sections: sections.filter(s => s.walls.length).map(s => ({ label: s.label ?? '', pts: placedVertices(s).map(p => ({ x: r(p.x), y: r(p.y) })), extra: isExtra(s) })),
    marks: marks.map(m => ({ n: m.n, kind: m.kind, label: kindInfo(m.kind).label, color: kindInfo(m.kind).color,
      pts: m.pts.map(p => ({ x: r(p.x), y: r(p.y) })), note: (m.note ?? '').trim(), section: m.section })),
  };
}
