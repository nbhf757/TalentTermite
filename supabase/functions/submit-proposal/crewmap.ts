// Crew map page for the materials list (Nathan 2026-12-04): the drawing outline with the rep's numbered marks
// (damage, repairs, drain lines...) and a legend, so the crew knows where to look. Pure layout, no pdf-lib, so the
// app's tests cover it; index.ts draws what this returns. Same shape as app/src/lib/crewMarks.ts CrewMap.
export type Pt = { x: number; y: number };
export type CrewMap = {
  sections: { label: string; pts: Pt[]; extra: boolean }[];
  marks: { n: number; kind: string; label: string; color: string; pts: Pt[]; note: string; section: string }[];
  joists?: string;   // joists added up by size, e.g. "6 x 2x8x12, 2 x 2x10x14"
};

/** Hex color to 0..1 rgb. */
export const rgbOf = (hex: string) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  return m ? { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 } : { r: 0.3, g: 0.3, b: 0.3 };
};

/** Fit the drawing (feet, y down) into a PDF box (points, y up). Returns a mapper from feet to page points. */
export function fitter(map: CrewMap, box: { x: number; y: number; w: number; h: number }) {
  const all = [...map.sections.flatMap(s => s.pts), ...map.marks.flatMap(m => m.pts)];
  if (!all.length) all.push({ x: 0, y: 0 });
  const xs = all.map(p => p.x), ys = all.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 10), spanY = Math.max(maxY - minY, 10);
  const scale = Math.min((box.w - 30) / spanX, (box.h - 30) / spanY);
  const ox = box.x + (box.w - spanX * scale) / 2, oy = box.y + box.h - (box.h - spanY * scale) / 2;
  return { scale, at: (p: Pt) => ({ x: ox + (p.x - minX) * scale, y: oy - (p.y - minY) * scale }) };
}

/** Valid map from an untrusted payload. Caps sizes so a bad payload can't blow up the PDF. */
function cleanParts(m: CrewMap): CrewMap {
  const pt = (p: Pt) => ({ x: Number(p?.x) || 0, y: Number(p?.y) || 0 });
  const str = (s: unknown, n: number) => String(s ?? '').slice(0, n);
  return {
    sections: (Array.isArray(m.sections) ? m.sections : []).slice(0, 20).map(s => ({ label: str(s.label, 40), extra: !!s.extra, pts: (s.pts ?? []).slice(0, 200).map(pt) })),
    marks: (Array.isArray(m.marks) ? m.marks : []).slice(0, 60).map(k => ({ n: 0, kind: str(k.kind, 20), label: str(k.label, 30), color: str(k.color, 7),
      pts: (k.pts ?? []).slice(0, 50).map(pt), note: str(k.note, 200), section: str(k.section, 40) })).filter(k => k.pts.length).map((k, i) => ({ ...k, n: i + 1 })),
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

/** Each wall's length in whole feet at its middle (same as the app's wallLabels). */
export function wallLabels(pts: Pt[]) {
  const out: { x: number; y: number; text: string }[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= 2) out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, text: `${Math.round(len)}'` });
  }
  return out;
}
