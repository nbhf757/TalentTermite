// The customer's crawl space in 3D (Nathan 2026-12-24): turns the rep's saved drawing and the work on the proposal into
// a plain description of a 3D scene. No AI and no server call; everything comes from the drawing:
//  - outlines, wall lengths and square feet are the drawing's own numbers (the same totals the proposal prints)
//  - every mark lands on its own spot, at the length it was drawn, in the lumber size the rep picked
//  - "The plan" shows only work on this proposal; taking a package off takes its repairs out of the picture
// What the drawing can't say (crawl height, the other floor joists) is a plain default, listed in ASSUMED for the viewer.
// components/crawl3dModel.ts draws it. The scene is saved with the proposal, so the emailed link shows the same thing.
import { computeSection, placedVertices, type Point, type Section } from './footprint';
import { ftIn, isComplete, kindInfo, type Mark } from './crewMarks';
import type { RepPhoto } from './repPhotos';
import type { Answers } from './inspection';
import type { Package } from './packages';
import { chords, isInside, without, type Span } from './region';

/** The rep's choices for one proposal, kept with the work. */
export type View3d = { on?: boolean; heightIn?: number | null; run?: 'x' | 'y' | null };
export type LineIn = { name: string; scope: string; note?: string; qty: number; pkg: string };

export const DEFAULT_HEIGHT_IN = 42, HEIGHT_MIN_IN = 18, HEIGHT_MAX_IN = 96;
export const JOIST_SPACING_FT = 16 / 12;
export const WALL_FT = 0.66;

export type XY = [number, number];
/** today: how it is now; pkgs = the packages that fix it, so it stays in The plan until one of them is on the proposal.
 *  plan: new work; pkgs = the packages it comes with. */
export type Part = {
  k: 'joist' | 'beam' | 'post' | 'pier' | 'rot' | 'termite' | 'tube' | 'water' | 'drain' | 'sump' | 'dehu' | 'subfloor' | 'sill' | 'band' | 'hole' | 'vent' | 'door'
    | 'station' | 'barrier' | 'insulation' | 'clean' | 'foam';
  when: 'today' | 'plan'; pkgs: string[]; pts: XY[];
  w?: number; d?: number;       // lumber width and depth, ft; a subfloor patch's side lengths
  style?: string;               // replace | add, old | new, cover | screen
  top?: number;                 // posts and piers: how far under the joists the top sits (the beam it carries)
  n?: XY;                       // things on a wall: unit direction pointing outside
};
export type Item = {
  key: string; t: string; d: { text: string; pkgs?: string[] }[]; at: [number, number, number][]; pkgs?: string[]; marks: string[];
};
export type WallPiece = { a: XY; b: XY; n: XY; kind: 'out' | 'mid' };
export type Scene = {
  v: 1; h: number; jd: number; run: 'x' | 'y';
  areas: XY[][]; pads: { pts: XY[]; label: string; kind: string }[]; noGo: XY[][];
  walls: WallPiece[]; dims: { x: number; y: number; n: XY; text: string }[];
  names: { x: number; y: number; text: string }[];
  openings: { at: XY; n: XY; w: number; id: string }[];
  parts: Part[]; today: Item[]; plan: Item[]; also: { text: string; pkg: string }[];
  measured: { sf: number }; assumed: string[];
  photos?: { spot: string; note: string; src: string }[];   // small copies for the customer's link
};

const r1 = (n: number) => Math.round(n * 100) / 100;
const xy = (p: Point): XY => [r1(p.x), r1(p.y)];
const pt = ([x, y]: XY): Point => ({ x, y });
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const word = (n: number, one: string, more = `${one}s`) => `${WORDS[n] ?? n} ${n === 1 ? one : more}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Real width and depth of a lumber size, in ft: "2x8x12" is 1.5 x 7.25 in, "6x6x8" 5.5 x 5.5, "Triple 2x10" 4.5 x 9.25. */
const REAL: Record<number, number> = { 1: 0.75, 2: 1.5, 3: 2.5, 4: 3.5, 6: 5.5, 8: 7.25, 10: 9.25, 12: 11.25 };
export function lumber(size: string | undefined, fallback: { w: number; d: number }): { w: number; d: number; ft: number | null } {
  const m = /(\d+)\s*[x×]\s*(\d+)(?:\s*[x×]\s*(\d+))?/i.exec(size ?? '');
  if (!m) return { ...fallback, ft: null };
  const ply = /triple/i.test(size!) ? 3 : /double/i.test(size!) ? 2 : 1, inch = (n: number) => REAL[n] ?? n;
  return { w: (inch(+m[1]) * ply) / 12, d: inch(+m[2]) / 12, ft: m[3] ? +m[3] : null };
}

/** Crawl space the 3D view is about: what the rep counts as crawl space, not garages, porches, slabs or the attic. */
const isCrawl = (s: Section) => s.includeInTotals && (s.areaType === 'crawlspace' || s.areaType === 'basement' || s.areaType === 'other') && s.walls.length >= 2;
const outline = (s: Section) => {
  const v = placedVertices(s), a = v[0], z = v[v.length - 1];
  return v.length > 3 && dist(a, z) < 0.05 ? v.slice(0, -1) : v;
};

/** The drawn walls as separate straight pieces: each stretch once, cut where walls meet, with the side that is outside. */
export function wallPieces(polys: Point[][]): WallPiece[] {
  const segs = polys.flatMap(ps => ps.map((a, i) => ({ a, b: ps[(i + 1) % ps.length] }))).filter(s => dist(s.a, s.b) > 0.05);
  const seen = new Set<string>(), out: WallPiece[] = [];
  const ends = segs.flatMap(s => [s.a, s.b]);
  for (const { a, b } of segs) {
    const L = dist(a, b), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, cuts = [0, L];
    for (const p of ends) { const t = (p.x - a.x) * ux + (p.y - a.y) * uy, off = Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux); if (off < 0.1 && t > 0.1 && t < L - 0.1) cuts.push(t); }
    for (const s of segs) { // walls that cross in the middle
      const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, den = ux * dy - uy * dx; if (Math.abs(den) < 1e-9) continue;
      const t = ((s.a.x - a.x) * dy - (s.a.y - a.y) * dx) / den, q = ((s.a.x - a.x) * uy - (s.a.y - a.y) * ux) / den;
      if (q > 0 && q < 1 && t > 0.1 && t < L - 0.1) cuts.push(t);
    }
    cuts.sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      if (cuts[i + 1] - cuts[i] < 0.05) continue;
      const p = { x: a.x + ux * cuts[i], y: a.y + uy * cuts[i] }, q = { x: a.x + ux * cuts[i + 1], y: a.y + uy * cuts[i + 1] };
      const key = [p, q].map(z => `${Math.round(z.x * 5)},${Math.round(z.y * 5)}`).sort().join('|');
      if (seen.has(key)) continue; seen.add(key);
      const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, nx = uy, ny = -ux;
      const one = isInside(polys, { x: mx + nx * 0.2, y: my + ny * 0.2 }), two = isInside(polys, { x: mx - nx * 0.2, y: my - ny * 0.2 });
      const f = one && !two ? -1 : 1;
      out.push({ a: xy(p), b: xy(q), n: [r1(nx * f) || 0, r1(ny * f) || 0], kind: one && two ? 'mid' : 'out' });
    }
  }
  return out;
}

/** Nearest spot on a drawn wall (doors, vents, sill plates sit on the wall they were marked at). */
export function onWall(walls: WallPiece[], p: Point, within = 3): { at: Point; wall: WallPiece } | null {
  let best: { at: Point; wall: WallPiece } | null = null, d = within;
  for (const w of walls) {
    const [ax, ay] = w.a, [bx, by] = w.b, l2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / l2)), at = { x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
    const q = dist(at, p) + (w.kind === 'mid' ? 0.3 : 0);
    if (q <= d) { d = q; best = { at, wall: w }; }
  }
  return best;
}

/** Spots of one finding, with ones close together sharing a pin. */
export function clusters(pts: Point[], gap = 4): Point[] {
  const groups: Point[][] = [];
  for (const p of pts) { const g = groups.find(g => g.some(q => dist(p, q) < gap)); if (g) g.push(p); else groups.push([p]); }
  return groups.map(g => { const c = { x: g.reduce((t, p) => t + p.x, 0) / g.length, y: g.reduce((t, p) => t + p.y, 0) / g.length }; return g.reduce((a, p) => (dist(p, c) < dist(a, c) ? p : a)); });
}

type Job = 'joist' | 'beam' | 'post' | 'subfloor' | 'sill' | 'band' | 'dehu' | 'sump' | 'drain' | 'vent' | 'screen' | 'vapor' | 'encap' | 'wood' | 'termite' | 'exclusion' | 'door' | 'insulOut' | 'insulIn';
const NOTHING = /(?!)/;
/** Which price-book item does which job. Custom and hourly lines count when the rep's description names the job. */
const DOES: Record<Job, { name: RegExp; note: RegExp }> = {
  joist: { name: /^Floor Joist/i, note: /\bjoists?\b/i },
  beam: { name: /^(Beam|Supplemental Beam)\b/i, note: /\b(beams?|girders?)\b/i },
  post: { name: /^(Strong Post|Pier )/i, note: /\b(piers?|posts?)\b/i },
  subfloor: { name: /^Subfloor/i, note: /sub-?\s?floor/i },
  sill: { name: /^Sill Plate/i, note: /\bsill/i },
  band: { name: /^(Band Board|Rim Joist)/i, note: /\b(band board|rim joist)/i },
  dehu: { name: /^(Dehumidifier (?!Maintenance)|Full Encapsulation)/i, note: /dehumidifier/i },
  sump: { name: /Sump Pump/i, note: /sump/i },
  drain: { name: /^French Drain/i, note: /\bdrain(?!age)/i },
  vent: { name: /^(Vent Covers|Full Encapsulation)/i, note: /vent covers?/i },
  screen: { name: /^Screen Crawl Vents/i, note: /screen/i },
  vapor: { name: /^(Vapor Barrier (?!Removal)|Full Encapsulation)/i, note: /(new|replace|install).*vapor barrier/i },
  encap: { name: /^Full Encapsulation/i, note: NOTHING },
  wood: { name: /^(Fungus|YCS|Full Encapsulation)/i, note: /fungus/i },
  termite: { name: /^(Termidor|Sentricon|Soil Pre)/i, note: /termite/i },
  exclusion: { name: /^Exclusion/i, note: /(exclusion|entry point|seal)/i },
  door: { name: /^New Crawl Door/i, note: /\bdoor\b/i },
  insulOut: { name: /^Crawl Space Insulation Removal/i, note: NOTHING },
  insulIn: { name: /^Crawl Space Insulation (Install|Removal \+ Install)/i, note: NOTHING },
};
const isLoose = (l: LineIn) => /^(Custom item|.*Hourly Work)/i.test(l.name);
const linesFor = (lines: LineIn[], job: Job) => lines.filter(l => (isLoose(l) ? DOES[job].note.test(l.note ?? '') : DOES[job].name.test(l.name)));

/** What a damage, damaged lumber or repair mark is about, from its type and note. */
export function damageJob(m: Pick<Mark, 'kind' | 'size' | 'note'>): Job | null {
  const s = `${m.size ?? ''} ${m.note ?? ''}`;
  if (/sub-?\s?floor/i.test(s)) return 'subfloor';
  if (/\bsill/i.test(s)) return 'sill';
  if (/band board|rim joist/i.test(s)) return 'band';
  if (/beam|girder/i.test(s)) return 'beam';
  if (/joist/i.test(s)) return 'joist';
  if (/\b(post|pier)/i.test(s)) return 'post';
  return null;
}

/** A beam or joist line: what the rep picked, else a sensible guess (shown to the rep, who can change it). */
export function guessWork(m: Pick<Mark, 'kind' | 'pts' | 'work'>, marks: Pick<Mark, 'kind' | 'pts'>[], lines: LineIn[] = []): 'replace' | 'add' {
  if (m.work) return m.work;
  if (m.kind === 'joist') return 'add';
  const add = lines.some(l => /^Supplemental Beam/i.test(l.name)), rep = lines.some(l => /^Beam\b/i.test(l.name));
  if (add !== rep) return add ? 'add' : 'replace';
  const a = m.pts[0], b = m.pts[m.pts.length - 1], L = dist(a, b) || 1;
  const carried = marks.some(p => { // a new beam comes with its posts
    if (p.kind !== 'pier' || !p.pts.length) return false;
    const q = p.pts[0], t = Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (L * L)));
    return dist(q, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }) < 1.5;
  });
  return carried ? 'add' : 'replace';
}

/** Marks that show up in 3D. Doors, notes, text and things outside don't make it worth opening by themselves. */
const SHOWS = new Set(['pier', 'beam', 'joist', 'dehu', 'sump', 'drain', 'vapor', 'vent_cover', 'termite', 'termite_damage', 'exclusion', 'screen_vent', 'damage', 'damaged_lumber', 'rot', 'water', 'repair']);
/** Marks a photo can be tied to. */
export const spotKinds = new Set<string>([...SHOWS, 'door', 'access', 'note']);
/** The mark closest to a tap on the drawing, or nothing when the tap is further than `within` feet from all of them. */
export function nearestSpot(marks: Pick<Mark, 'id' | 'pts'>[], p: Point, within: number): string | null {
  let best: string | null = null, d = within;
  for (const m of marks) for (let i = 0; i < m.pts.length; i++) {
    const a = m.pts[i], b = m.pts[i + 1] ?? a, L2 = dist(a, b) ** 2 || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2));
    const q = dist(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); if (q < d) { d = q; best = m.id; }
  }
  return best;
}
export const MIN_MARKS = 3, MIN_SF = 100;
const allMarks = (sections: Section[]) => sections.flatMap(s => s.marks ?? []).filter(isComplete);
export function worth3d(sections: Section[]): boolean {
  const sf = sections.filter(isCrawl).reduce((t, s) => t + computeSection(s).areaSf, 0);
  return sf >= MIN_SF && allMarks(sections).filter(m => SHOWS.has(m.kind)).length >= MIN_MARKS;
}

export function buildScene({ sections, isExtra, lines, view = {}, barrierWorn = false }: {
  sections: Section[]; isExtra: (s: Section) => boolean; lines: LineIn[]; view?: View3d;
  /** The inspection says there is a vapor barrier and it needs attention; otherwise the ground is drawn bare. */
  barrierWorn?: boolean;
}): Scene | null {
  const crawl = sections.filter(s => isCrawl(s) && !isExtra(s));
  if (!crawl.length) return null;
  const measured = { sf: Math.round(crawl.reduce((t, s) => t + computeSection(s).areaSf, 0)) };
  const polys = crawl.map(outline), marks = allMarks(sections), walls = wallPieces(polys);
  const of = (...ks: Mark['kind'][]) => marks.filter(m => ks.includes(m.kind));
  const does = (j: Job) => linesFor(lines, j), pk = (ls: LineIn[]) => [...new Set(ls.map(l => l.pkg))];
  const h = Math.min(HEIGHT_MAX_IN, Math.max(HEIGHT_MIN_IN, view.heightIn || DEFAULT_HEIGHT_IN)) / 12;

  // Joist depth: the size used most on this job, else 2x8. Direction: the way the marked joists run, else across the beams, else the short way.
  const sizes = [...of('joist').map(m => m.size ?? ''), ...does('joist').map(l => /2x\d+x\d+/.exec(l.name)?.[0] ?? '')].filter(Boolean);
  const common = [...sizes].sort((a, b) => sizes.filter(s => s === b).length - sizes.filter(s => s === a).length)[0];
  const typical = lumber(common, { w: 0.125, d: REAL[8] / 12 });
  const across = (ms: Mark[]) => ms.reduce((t, m) => { const a = m.pts[0], b = m.pts[m.pts.length - 1]; return t + (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 1 : -1) * dist(a, b); }, 0);
  const jx = across(of('joist').filter(m => m.pts.length > 1)), bx = across(of('beam'));
  const xs = polys.flat().map(p => p.x), ys = polys.flat().map(p => p.y);
  const run = view.run ?? (jx ? (jx > 0 ? 'x' : 'y') : bx ? (bx > 0 ? 'y' : 'x') : Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys) ? 'y' : 'x');

  const parts: Part[] = [], today: Item[] = [], plan: Item[] = [], used = new Set<LineIn>(), openings: Scene['openings'] = [];
  const notes = (ms: Mark[]) => { const ns = [...new Set(ms.map(m => (m.note ?? '').trim()).filter(Boolean))]; return ns.length ? [{ text: `Inspector's note: ${ns.slice(0, 4).join(' ')}` }] : []; };
  const mid = (m: Mark): Point => { const a = m.pts[0], b = m.pts[m.pts.length - 1]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  const pins = (ms: Mark[], z: number, gap = 4) => clusters(ms.map(mid), gap).slice(0, 12).map(p => [...xy(p), r1(z)] as [number, number, number]);
  const see = (key: string, t: string, text: string, ms: Mark[], z: number, gap?: number) => today.push({ key, t, d: [{ text }, ...notes(ms)], at: pins(ms, z, gap), marks: ms.map(m => m.id) });
  const fix = (key: string, t: string, ls: LineIn[], ms: Mark[], z: number, extra: string[] = [], at?: Item['at']) => {
    ls.forEach(l => used.add(l));
    plan.push({ key, t, d: [...ls.map(l => ({ text: l.scope, pkgs: [l.pkg] })), ...extra.map(text => ({ text }))], at: at ?? pins(ms, z), pkgs: pk(ls), marks: ms.map(m => m.id) });
  };
  const lengths = (ms: Mark[]) => `As drawn: ${list(ms.map(m => ftIn(m.pts.slice(1).reduce((t, p, i) => t + dist(p, m.pts[i]), 0))))}.`;
  const sum = (ls: LineIn[]) => ls.reduce((t, l) => t + (isLoose(l) ? 0 : l.qty), 0);

  // ---- joists ----
  const joistPts = (m: Mark): Point[] => {
    if (m.pts.length > 1) return m.pts;
    const p = m.pts[0], ft = lumber(m.size, typical).ft ?? 8, c = run === 'x' ? p.x : p.y; // older drawings have a joist as one point
    const s = chords(polys, run, run === 'x' ? p.y : p.x).find(([a, b]) => c >= a - 1 && c <= b + 1) ?? [c - ft / 2, c + ft / 2] as Span;
    const L = Math.min(ft, s[1] - s[0]), a = Math.min(Math.max(c - L / 2, s[0]), s[1] - L);
    return run === 'x' ? [{ x: a, y: p.y }, { x: a + L, y: p.y }] : [{ x: p.x, y: a }, { x: p.x, y: a + L }];
  };
  const badJoists = marks.filter(m => m.kind === 'damaged_lumber' && damageJob(m) === 'joist');
  const joists = [...of('joist'), ...badJoists], jl = does('joist');
  if (joists.length) {
    for (const m of joists) {
      const z = lumber(m.kind === 'joist' ? m.size : common, typical), pts = joistPts(m).map(xy), base = { k: 'joist' as const, pts, w: z.w, d: z.d, pkgs: pk(jl) };
      parts.push({ ...base, when: 'today', style: 'old' });
      if (jl.length) parts.push({ ...base, when: 'plan', style: guessWork({ ...m, kind: 'joist' }, marks) });
    }
    const n = joists.reduce((t, m) => t + (m.count && m.count > 0 ? m.count : 1), 0);
    see('joist', n === 1 ? 'Floor joist to repair' : 'Floor joists to repair', `The inspector marked ${word(n, 'floor joist')} here. Joists are the boards that hold up your floor.`, joists, h + 0.2, 6);
    if (jl.length) {
      const swap = joists.every(m => guessWork({ ...m, kind: 'joist' }, marks) === 'replace'), q = sum(jl);
      fix('joist', q ? `New lumber for ${word(q, 'floor joist')}` : 'New floor joist lumber', jl, joists, h + 0.2, [swap ? 'The marked joists come out and new ones go in.' : 'The new lumber goes in alongside the marked joists.']);
      plan[plan.length - 1].at = pins(joists, h + 0.2, 6);
    }
  }

  // ---- beams, posts and piers ----
  const badBeams = marks.filter(m => m.kind === 'damaged_lumber' && damageJob(m) === 'beam');
  const beams = [...of('beam'), ...badBeams], bl = does('beam');
  const beamDim = (m: Mark) => lumber(m.kind === 'beam' ? m.size : undefined, { w: 5.5 / 12, d: 5.5 / 12 });
  const workOf = (m: Mark) => (m.kind === 'beam' ? guessWork(m, marks, lines) : 'replace');
  for (const style of ['replace', 'add'] as const) {
    const ms = beams.filter(m => workOf(m) === style);
    if (!ms.length) continue;
    const want = style === 'add' ? /^Supplemental/i : /^Beam\b/i, both = bl.some(l => want.test(l.name));
    const ls = bl.filter(l => isLoose(l) || want.test(l.name) || !both); // each kind of beam reads its own line when there is one
    for (const m of ms) {
      const z = beamDim(m), base = { k: 'beam' as const, pts: m.pts.map(xy), w: z.w, d: z.d, pkgs: pk(ls) };
      if (style === 'replace') parts.push({ ...base, when: 'today', style: 'old' });
      if (ls.length) parts.push({ ...base, when: 'plan', style });
    }
    if (style === 'replace') {
      see('beam', 'Beam to replace', 'This stretch of the main beam, which carries the floor joists, is marked to be replaced.', ms, h - 0.3);
      if (ls.length) fix('beam', 'Beam replaced', ls, ms, h - 0.3, [lengths(ms)]);
    } else {
      see('support', 'Floor that needs more support', 'The inspector marked this part of the floor for added support.', ms, h - 0.1);
      if (ls.length) { const q = ls.filter(l => want.test(l.name)).reduce((t, l) => t + l.qty, 0); fix('support', q ? `${cap(word(q, 'added beam'))}` : 'Added support beams', ls, ms, h - 0.3, [lengths(ms)]); }
    }
  }
  const piers = of('pier'), pl = does('post');
  if (piers.length) {
    const strong = pl.filter(l => /^Strong Post/i.test(l.name)), masonry = pl.filter(l => /^Pier /i.test(l.name));
    const nearBeam = (p: Point) => beams.find(b => { const a = b.pts[0], z = b.pts[b.pts.length - 1], L2 = dist(a, z) ** 2 || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (z.x - a.x) + (p.y - a.y) * (z.y - a.y)) / L2)); return dist(p, { x: a.x + (z.x - a.x) * t, y: a.y + (z.y - a.y) * t }) < 1.2; });
    // Both sold on one job: posts go with the added beams first, as many as were sold.
    let left = strong.length && masonry.length ? sum(strong) : Infinity;
    const isPost = new Map<string, boolean>();
    for (const m of [...piers].sort((a, b) => Number(!!nearBeam(b.pts[0])) - Number(!!nearBeam(a.pts[0])))) { const yes = !masonry.length || (strong.length > 0 && left > 0); if (yes) left--; isPost.set(m.id, yes); }
    const put = (ms: Mark[], ls: LineIn[], k: 'post' | 'pier') => {
      for (const m of ms) {
        const b = nearBeam(m.pts[0]), base = { k, pts: [xy(m.pts[0])], top: b ? r1(beamDim(b).d) : 0, pkgs: pk(ls) };
        if (k === 'pier') parts.push({ ...base, when: 'today', style: 'old' });
        if (ls.length) parts.push({ ...base, when: 'plan', style: 'new' });
      }
    };
    const posts = piers.filter(m => isPost.get(m.id)), blocks = piers.filter(m => !isPost.get(m.id));
    const loose = pl.filter(isLoose), sl = strong.length ? strong : loose;
    put(posts, sl, 'post'); put(blocks, masonry, 'pier');
    if (posts.length) {
      if (!today.some(i => i.key === 'support')) see('post', 'Spots that need a support post', 'The inspector marked these spots under the floor framing for support.', posts, h - 0.6);
      if (sl.length) fix('post', cap(word(sum(sl) || posts.length, 'support post')), sl, posts, h * 0.45);
    }
    if (blocks.length) {
      see('pier', `${blocks.length === 1 ? 'Pier' : 'Piers'} that ${blocks.length === 1 ? 'needs' : 'need'} work`, 'Piers hold up the main beam. These are marked for repair.', blocks, h * 0.5);
      fix('pier', blocks.length === 1 ? 'Pier repaired' : 'Piers repaired', masonry, blocks, h * 0.5);
    }
  }

  // ---- other damage: subfloor, sill plate, band board, anything else marked ----
  const hurt = marks.filter(m => ['damage', 'damaged_lumber', 'repair'].includes(m.kind) && !badJoists.includes(m) && !badBeams.includes(m));
  const groups = new Map<string, Mark[]>();
  for (const m of hurt) { const j = damageJob(m) ?? 'other'; groups.set(j, [...(groups.get(j) ?? []), m]); }
  const NAMES: Partial<Record<string, [string, string, string]>> = {
    subfloor: ['Damaged subfloor', 'The wood floor above the joists is marked for repair here. It is lifted up so you can see the joists under it.', 'New subfloor'],
    sill: ['Damaged sill plate', 'The sill plate is the board that sits on the foundation wall and carries the floor framing.', 'New sill plate'],
    band: ['Damaged band board', 'The band board closes off the ends of the floor joists along the outside wall.', 'New band board'],
    joist: ['Joist damage', 'The inspector marked damage on the floor joists here.', 'Joists repaired'],
    beam: ['Beam damage', 'The inspector marked damage on the beam here.', 'Beam repaired'],
    post: ['Support that needs work', 'The inspector marked a support here that needs work.', 'Support repaired'],
  };
  for (const [j, ms] of groups) {
    const ls = j === 'other' ? [] : does(j as Job);
    if (j === 'subfloor') {
      const lineSf = ls.filter(l => /top down/i.test(l.name)).reduce((t, l) => t + l.qty, 0), points = ms.filter(m => m.pts.length < 2).length || 1;
      const side = lineSf ? Math.sqrt(lineSf / points) : 4;
      for (const m of ms) {
        const p = mid(m), long = m.pts.length > 1, w = long ? Math.max(2, Math.abs(m.pts[0].x - m.pts[1].x)) : side, d = long ? Math.max(2, Math.abs(m.pts[0].y - m.pts[1].y)) : side;
        const at = [xy(settle(polys, p, w, d))];
        parts.push({ k: 'subfloor', when: 'today', style: 'old', pts: at, w: r1(w), d: r1(d), pkgs: pk(ls) });
        if (ls.length) parts.push({ k: 'subfloor', when: 'plan', style: 'new', pts: at, w: r1(w), d: r1(d), pkgs: pk(ls) });
      }
    } else if (j === 'sill' || j === 'band') {
      for (const m of ms) {
        const a = onWall(walls, m.pts[0], 4), b = onWall(walls, m.pts[m.pts.length - 1], 4);
        if (!a || !b) continue;
        let p = a.at, q = b.at;
        if (dist(p, q) < 0.5 || a.wall !== b.wall) { // one point, or an end that landed round a corner: 4 ft along the wall it is on
          const w = a.wall, L = dist(pt(w.a), pt(w.b)), ux = (w.b[0] - w.a[0]) / L, uy = (w.b[1] - w.a[1]) / L, t = dist(pt(w.a), p);
          const along = dist(p, q) < 0.5 ? 2 : 0;
          if (along) { p = { x: w.a[0] + ux * Math.max(0, t - along), y: w.a[1] + uy * Math.max(0, t - along) }; q = { x: w.a[0] + ux * Math.min(L, t + along), y: w.a[1] + uy * Math.min(L, t + along) }; }
        }
        const base = { k: j as 'sill' | 'band', pts: [xy(p), xy(q)], n: a.wall.n, pkgs: pk(ls) };
        parts.push({ ...base, when: 'today', style: 'old' });
        if (ls.length) parts.push({ ...base, when: 'plan', style: 'new' });
      }
    } else if (j === 'other') {
      for (const m of ms.filter(m => m.kind !== 'repair')) parts.push({ k: 'rot', when: 'today', pts: [xy(mid(m))], w: 1.4, pkgs: [] });
    }
    const z = j === 'post' ? h * 0.5 : j === 'subfloor' ? h + 0.9 : h + 0.1, name = NAMES[j];
    if (name) { see(`hurt-${j}`, name[0], name[1], ms, z); if (ls.length && !plan.some(p => p.key === j)) fix(`hurt-${j}`, name[2], ls, ms, z); }
    else for (const m of ms) {
      const label = m.kind === 'damage' && m.size && m.size !== 'Other' ? m.size : kindInfo(m.kind).label;
      today.push({ key: `m-${m.id}`, t: label, d: [{ text: (m.note ?? '').trim() || 'The inspector marked this spot on the drawing.' }], at: pins([m], z), marks: [m.id] });
    }
  }

  // ---- fungus, termites ----
  const rot = of('rot'), wood = does('wood');
  for (const m of rot) parts.push({ k: 'rot', when: 'today', pts: [xy(m.pts[0])], w: 2.4, pkgs: pk(wood) });
  if (rot.length) see('rot', 'Wood rot or fungus', `The inspector marked ${word(rot.length, 'spot')} of wood rot or fungus on the framing.`, rot, h + 0.2, 3);
  if (wood.length) { parts.push({ k: 'clean', when: 'plan', pts: [], pkgs: pk(wood) }); }
  const bugs = of('termite'), bitten = of('termite_damage'), tl = does('termite');
  for (const m of bugs) { const w = onWall(walls, m.pts[0], 2); parts.push(w ? { k: 'tube', when: 'today', pts: [xy(w.at)], n: w.wall.n, pkgs: pk(tl) } : { k: 'termite', when: 'today', pts: [xy(m.pts[0])], w: 1.2, pkgs: pk(tl) }); }
  for (const m of bitten) parts.push({ k: 'termite', when: 'today', pts: [xy(m.pts[0])], w: 1.6, pkgs: [] });
  if (bugs.length) see('termite', 'Evidence of termites', `The inspector marked ${word(bugs.length, 'spot')} with evidence of termites.`, bugs, h * 0.6);
  if (bitten.length) see('termite-dmg', 'Termite damage', `The inspector marked ${word(bitten.length, 'spot')} of termite damage.`, bitten, h + 0.1);
  if (tl.length) {
    const st = of('sentricon'); for (const m of st) parts.push({ k: 'station', when: 'plan', pts: [xy(m.pts[0])], pkgs: pk(tl) });
    if (st.length) fix('termite', 'Termite protection', tl, st, 0.3); else if (bugs.length + bitten.length) fix('termite', 'Termite protection', tl, [...bugs, ...bitten], h * 0.6);
  }

  // ---- water ----
  const wet = of('water'), dl = does('drain'), sl = does('sump');
  for (const m of wet) parts.push({ k: 'water', when: 'today', pts: [xy(m.pts[0])], w: 2.4, pkgs: pk([...dl, ...sl]) });
  if (wet.length) see('water', 'Standing water', `The inspector marked standing water in ${word(wet.length, 'spot')}.`, wet, 0.3);
  if (dl.length) for (const m of of('drain')) parts.push({ k: 'drain', when: 'plan', pts: m.pts.map(xy), pkgs: pk(dl) });
  if (dl.length && of('drain').length) fix('drain', 'French drain', dl, of('drain'), 0.3, [lengths(of('drain'))]);
  if (sl.length) for (const m of of('sump')) parts.push({ k: 'sump', when: 'plan', pts: [xy(m.pts[0])], pkgs: pk(sl) });
  if (sl.length && of('sump').length) fix('sump', 'Sump pump', sl, of('sump'), 0.5);

  // ---- ground cover, air ----
  const vapor = does('vapor'), encap = does('encap'), vm = of('vapor');
  const centre = (() => { // a spot well inside, for things that cover the whole space
    const big = [...crawl].sort((a, b) => computeSection(b).areaSf - computeSection(a).areaSf)[0], o = outline(big), c = { x: o.reduce((t, p) => t + p.x, 0) / o.length, y: o.reduce((t, p) => t + p.y, 0) / o.length };
    if (isInside(polys, c)) return c;
    const row = [c.y, c.y + 3, c.y - 3, c.y + 8, c.y - 8].map(y => ({ y, s: chords(polys, 'x', y).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] })).find(q => q.s);
    return row ? { x: (row.s[0] + row.s[1]) / 2, y: row.y } : c;
  })();
  const ground = (z: number): Item['at'] => (vm.length ? pins(vm, z) : [[...xy({ x: centre.x + 2, y: centre.y + 3 }), z]]);
  if (vapor.length) {
    const ids = vm.map(m => m.id), sf = sum(vapor.filter(l => /Vapor|Encapsulation/i.test(l.name)));
    if (barrierWorn) parts.push({ k: 'barrier', when: 'today', style: 'old', pts: [], pkgs: pk(vapor) });
    parts.push({ k: 'barrier', when: 'plan', style: 'new', pts: [], pkgs: pk(vapor) });
    if (encap.length) parts.push({ k: 'foam', when: 'plan', style: encap.some(l => /with foam/i.test(l.name)) ? 'foam' : 'liner', pts: [], pkgs: pk(encap) });
    today.push({ key: 'vapor', t: barrierWorn ? 'Worn vapor barrier' : 'Ground that needs a vapor barrier', d: [{ text: 'Moisture rises from bare or poorly covered ground into the wood above it.' }, ...notes(vm)], at: ground(0.2), marks: ids });
    // Sold for less ground than the drawing has: say so rather than let the picture promise all of it.
    const part = sf > 0 && sf < measured.sf * 0.95 ? [`This covers ${sf.toLocaleString('en-US')} of the ${measured.sf.toLocaleString('en-US')} sq ft shown.`] : [];
    fix('vapor', encap.length ? 'Crawl space sealed' : 'New vapor barrier', vapor, vm, 0.2, part, ground(0.2));
  }
  if (wood.length) fix('rot', encap.length && wood.length === encap.length ? 'Wood treated' : 'Wood cleaned and treated', wood.filter(l => !encap.includes(l)).length ? wood.filter(l => !encap.includes(l)) : wood, rot, h + 0.2, [],
    rot.length ? pins(rot, h + 0.2, 3) : [[...xy({ x: centre.x - 4, y: centre.y - 3 }), h + 0.2]]);
  const dehu = of('dehu'), dh = does('dehu');
  for (const m of dehu) {
    if (dh.some(l => /Swap/i.test(l.name))) parts.push({ k: 'dehu', when: 'today', style: 'old', pts: [xy(m.pts[0])], pkgs: pk(dh) });
    if (dh.length) parts.push({ k: 'dehu', when: 'plan', style: 'new', pts: [xy(m.pts[0])], pkgs: pk(dh) });
  }
  if (dehu.length && dh.some(l => /Swap/i.test(l.name))) see('dehu', 'Dehumidifier to replace', 'The dehumidifier here now is marked to be replaced.', dehu, 1.6);
  if (dehu.length && dh.length) fix('dehu', 'New dehumidifier', dh.filter(l => /^Dehu/i.test(l.name)).length ? dh.filter(l => /^Dehu/i.test(l.name)) : dh, dehu, 1.8);
  const oldIn = does('insulOut'), newIn = does('insulIn');
  if (oldIn.length) parts.push({ k: 'insulation', when: 'today', style: 'old', pts: [], pkgs: pk(oldIn) });
  if (newIn.length) parts.push({ k: 'insulation', when: 'plan', style: 'new', pts: [], pkgs: pk(newIn) });
  if (oldIn.length) today.push({ key: 'insulation', t: 'Old insulation', d: [{ text: 'The old insulation between the joists is marked to come out. You can see it when you go inside.' }], at: [], marks: [] });
  const il = [...new Set([...oldIn, ...newIn])];
  if (il.length) fix('insulation', newIn.length ? 'New insulation' : 'Old insulation removed', il, [], h, [], []);

  // ---- things on the walls: vents, doors, rodent entries ----
  const vents = (kind: 'vent_cover' | 'screen_vent', job: 'vent' | 'screen', style: string, see1: string, see2: string, done: string) => {
    const ms = of(kind), ls = does(job); if (!ms.length) return;
    for (const m of ms) {
      const w = onWall(walls, m.pts[0], 4); if (!w) continue;
      const base = { k: 'vent' as const, pts: [xy(w.at)], n: w.wall.n, pkgs: pk(ls) };
      parts.push({ ...base, when: 'today', style: 'open' }); if (ls.length) parts.push({ ...base, when: 'plan', style });
    }
    see(kind, see1, see2.replace('#', cap(word(ms.length, 'foundation vent')) + (ms.length === 1 ? ' is' : ' are')), ms, h - 0.6, 3);
    if (ls.length) fix(kind, done, ls.some(l => /^(Vent|Screen)/i.test(l.name)) ? ls.filter(l => /^(Vent|Screen)/i.test(l.name)) : ls, ms, h - 0.6);
  };
  vents('vent_cover', 'vent', 'cover', 'Open foundation vents', '# marked. Open vents let damp outside air into the crawl space.', 'Vents covered');
  vents('screen_vent', 'screen', 'screen', 'Vents to screen', '# marked to be screened against rodents.', 'Vents screened');

  const dl2 = does('door'), wantsNew = (m: Mark) => /new|install|replace|cut/i.test(m.note ?? '');
  const doors = of('door', 'access').sort((a, b) => Number(wantsNew(b)) - Number(wantsNew(a)) || Number(b.kind === 'door') - Number(a.kind === 'door'));
  let newDoors = dl2.reduce((t, l) => t + (isLoose(l) ? 1 : l.qty), 0);
  const fresh: Mark[] = [];
  for (const m of doors) {
    const w = onWall(walls, m.pts[0], 4); if (!w) continue;
    const isNew = newDoors > 0, cutIn = isNew && /cut/i.test(m.note ?? '');
    openings.push({ at: xy(w.at), n: w.wall.n, w: 2.6, id: m.id });
    const base = { k: 'door' as const, pts: [xy(w.at)], n: w.wall.n };
    parts.push({ ...base, when: 'today', style: cutIn ? 'wall' : 'old', pkgs: isNew ? pk(dl2) : [] });
    if (isNew) { parts.push({ ...base, when: 'plan', style: 'new', pkgs: pk(dl2) }); fresh.push(m); newDoors--; }
  }
  if (fresh.length) {
    see('door', fresh.length === 1 ? 'Access door' : 'Access doors', fresh.length === 1 ? 'The way into the crawl space is marked for a new door.' : 'The ways into the crawl space are marked for new doors.', fresh, 1.4);
    fix('door', fresh.length === 1 ? 'New access door' : 'New access doors', dl2, fresh, 1.4);
  }
  const holes = of('exclusion'), xl = does('exclusion');
  for (const m of holes) {
    const w = onWall(walls, m.pts[0], 4); if (!w) continue;
    const base = { k: 'hole' as const, pts: [xy(w.at)], n: w.wall.n, pkgs: pk(xl) };
    parts.push({ ...base, when: 'today', style: 'open' }); if (xl.length) parts.push({ ...base, when: 'plan', style: 'sealed' });
  }
  if (holes.length) see('exclusion', holes.length === 1 ? 'Rodent entry point' : 'Rodent entry points', `The inspector marked ${word(holes.length, 'spot')} where rodents can get in.`, holes, 1.2);
  if (holes.length && xl.length) fix('exclusion', holes.length === 1 ? 'Entry point sealed' : 'Entry points sealed', xl, holes, 1.2);

  // The rep's own notes on the drawing.
  for (const m of of('note')) if ((m.note ?? '').trim()) today.push({ key: `m-${m.id}`, t: 'Inspector\'s note', d: [{ text: m.note!.trim() }], at: pins([m], 1.2), marks: [m.id] });

  const label = (s: Section) => (s.nameHidden ? '' : (s.label ?? '').trim());
  const dims: Scene['dims'] = [], names: Scene['names'] = [], said = new Set<string>();
  for (const s of crawl) {
    const v = placedVertices(s);
    for (let i = 0; i + 1 < v.length; i++) {
      const a = v[i], b = v[i + 1], L = dist(a, b); if (L < 0.5) continue;
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, w = onWall(walls, m, 0.5), key = `${Math.round(m.x)},${Math.round(m.y)},${ftIn(L)}`;
      if (said.has(key)) continue; said.add(key);
      dims.push({ x: r1(m.x), y: r1(m.y), n: w?.wall.n ?? [0, 0], text: ftIn(L) });
    }
    const o = outline(s), c = o.length ? { x: o.reduce((t, p) => t + p.x, 0) / o.length, y: o.reduce((t, p) => t + p.y, 0) / o.length } : { x: 0, y: 0 };
    if (crawl.length > 1) names.push({ ...{ x: r1(c.x), y: r1(c.y) }, text: `${label(s) ? `${label(s)}: ` : ''}${Math.round(computeSection(s).areaSf).toLocaleString('en-US')} sq ft` });
  }
  const pads: Scene['pads'] = [
    ...sections.filter(s => !crawl.includes(s) && s.areaType !== 'attic' && s.walls.length >= 3).map(s => ({ pts: outline(s).map(xy), label: label(s), kind: 'building' })),
    ...of('pool', 'deck', 'driveway', 'shed').map(m => { const [a, b] = m.pts; return { pts: [xy(a), xy({ x: b.x, y: a.y }), xy(b), xy({ x: a.x, y: b.y })], label: kindInfo(m.kind).label, kind: m.kind }; }),
  ];
  const helper = /^(Pull Permit|Permit|Dumpster)/i;
  return {
    v: 1, h: r1(h), jd: r1(typical.d), run, areas: polys.map(p => p.map(xy)), pads,
    noGo: of('area').map(m => { const [a, b] = m.pts; return [xy(a), xy({ x: b.x, y: a.y }), xy(b), xy({ x: a.x, y: b.y })]; }),
    walls, dims, names, openings, parts, today, plan,
    also: lines.filter(l => !used.has(l) && !helper.test(l.name)).map(l => ({ text: l.scope, pkg: l.pkg })),
    measured,
    assumed: [
      view.heightIn ? '' : `Crawl space height (shown at ${ftIn(DEFAULT_HEIGHT_IN / 12)})`,
      'The floor joists nobody marked, shown 16 inches apart',
      beams.some(m => workOf(m) === 'replace') ? 'The rest of the main beam on either side of a marked stretch' : '',
      'Block foundation walls',
      vapor.length && barrierWorn ? 'What the old ground cover looks like' : '',
    ].filter(Boolean),
  };
}

/** Slides a w x d patch so it stays on the floor when it was marked near a wall. */
function settle(polys: Point[][], p: Point, w: number, d: number): Point {
  let { x, y } = p;
  const row = chords(polys, 'x', y).find(([a, b]) => x >= a && x <= b); if (row && row[1] - row[0] > w) x = Math.min(Math.max(x, row[0] + w / 2 + 0.1), row[1] - w / 2 - 0.1);
  const col = chords(polys, 'y', x).find(([a, b]) => y >= a && y <= b); if (col && col[1] - col[0] > d) y = Math.min(Math.max(y, col[0] + d / 2 + 0.1), col[1] - d / 2 - 0.1);
  return { x, y };
}

const kept = (pkgs: string[], off: string[]) => pkgs.some(p => !off.includes(p));
/** Whether a part shows today, or in the plan with some packages left out. */
export const partShows = (p: Part, when: 'today' | 'plan', off: string[] = []) =>
  when === 'today' ? p.when === 'today' : p.when === 'plan' ? kept(p.pkgs, off) : !kept(p.pkgs, off);
/** The numbered list beside the model. */
export function itemsFor(s: Scene, when: 'today' | 'plan', off: string[] = []): Item[] {
  if (when === 'today') return s.today;
  return s.plan.filter(i => !i.pkgs || kept(i.pkgs, off)).map(i => ({ ...i, d: i.d.filter(d => !d.pkgs || kept(d.pkgs, off)) }));
}

/** Found today with no repair for it in the plan (never sold, or its package was left out), so the plan doesn't promise it. */
export function leftOver(s: Scene, off: string[] = []): Item[] {
  const plan = itemsFor(s, 'plan', off), done = new Set(plan.flatMap(i => i.marks)), keys = new Set(plan.map(i => i.key));
  const drained = keys.has('drain') || keys.has('sump');
  return s.today.filter(i => !i.key.startsWith('m-') && !(i.key === 'water' && drained) && (i.marks.length ? !i.marks.some(m => done.has(m)) : !keys.has(i.key)));
}

/** The floor framing nobody marked: joists 16 in apart wall to wall, and what is left of a main beam that has a marked stretch. */
export function framing(s: Scene): { joists: { at: number; from: number; to: number }[]; beams: { a: XY; b: XY; w: number; d: number }[] } {
  const polys = s.areas.map(a => a.map(pt)), along = (p: XY) => (s.run === 'x' ? p[0] : p[1]), across = (p: XY) => (s.run === 'x' ? p[1] : p[0]);
  const cs = polys.flat().map(p => (s.run === 'x' ? p.y : p.x)), lo = Math.min(...cs), hi = Math.max(...cs);
  const marked = s.parts.filter(p => p.k === 'joist' && p.when === 'today'), joists: { at: number; from: number; to: number }[] = [];
  const midWalls = s.walls.filter(w => w.kind === 'mid' && Math.abs(across(w.a) - across(w.b)) > 0.5);
  for (let c = lo + JOIST_SPACING_FT; c < hi - 0.3; c += JOIST_SPACING_FT) {
    const cuts: Span[] = [];
    for (const m of marked) {
      const [a, b] = [m.pts[0], m.pts[m.pts.length - 1]], c0 = Math.min(across(a), across(b)), c1 = Math.max(across(a), across(b)), a0 = Math.min(along(a), along(b)), a1 = Math.max(along(a), along(b));
      if (c > c0 - 0.6 && c < c1 + 0.6) cuts.push(a1 - a0 > c1 - c0 ? [a0, a1] : [a0 - 0.1, a1 + 0.1]);
    }
    for (const w of midWalls) { // joists stop on a wall between two parts of the crawl space
      const c0 = across(w.a), c1 = across(w.b); if (c < Math.min(c0, c1) || c > Math.max(c0, c1)) continue;
      const t = along(w.a) + ((along(w.b) - along(w.a)) * (c - c0)) / (c1 - c0); cuts.push([t - 0.06, t + 0.06]);
    }
    for (const [from, to] of without(chords(polys, s.run, c), cuts)) if (to - from > 0.4) joists.push({ at: r1(c), from: r1(from), to: r1(to) });
  }
  const old = s.parts.filter(p => p.k === 'beam' && p.when === 'today'), beams: { a: XY; b: XY; w: number; d: number }[] = [], done: { flat: boolean; at: number }[] = [];
  for (const m of old) {
    const a = m.pts[0], b = m.pts[m.pts.length - 1], flat = Math.abs(a[1] - b[1]) < 0.4, tall = Math.abs(a[0] - b[0]) < 0.4;
    if (flat === tall) continue; // crooked: the drawing doesn't say where the rest of the beam runs
    const at = flat ? (a[1] + b[1]) / 2 : (a[0] + b[0]) / 2, i = flat ? 0 : 1;
    if (done.some(q => q.flat === flat && Math.abs(q.at - at) < 0.6)) continue; done.push({ flat, at });
    const cuts = old.filter(o => { const p = o.pts[0], q = o.pts[o.pts.length - 1]; return Math.abs(p[1 - i] - at) < 0.6 && Math.abs(q[1 - i] - at) < 0.6; }).map(o => { const p = o.pts[0][i], q = o.pts[o.pts.length - 1][i]; return [Math.min(p, q), Math.max(p, q)] as Span; });
    const own = chords(polys, flat ? 'x' : 'y', at).filter(([p, q]) => cuts.some(([x, y]) => y > p && x < q));
    for (const [p, q] of without(own, cuts)) if (q - p > 0.7) beams.push(flat ? { a: [r1(p), at], b: [r1(q), at], w: m.w!, d: m.d! } : { a: [at, r1(p)], b: [at, r1(q)], w: m.w!, d: m.d! });
  }
  return { joists, beams };
}

/** Photos the rep tied to a spot on the drawing, for one item. */
export const photosFor = <P extends Pick<RepPhoto, 'spot'>>(i: Item, photos: P[]) => photos.filter(p => p.spot && i.marks.includes(p.spot));

/** The scene for a proposal: only the packages kept on it. Null when the rep left 3D off or there is too little to show. */
export function proposalScene({ sections, isExtra, packages, view, answers }: {
  sections: Section[]; isExtra: (s: Section) => boolean; packages: Package[]; view?: View3d; answers?: Answers;
}): Scene | null {
  if (!view?.on || !worth3d(sections)) return null;
  const lines = packages.flatMap(p => p.lines.map((l, i): LineIn => ({ name: l.item.name, scope: p.scope[i], note: l.note, qty: l.qty, pkg: p.key })));
  return buildScene({ sections, isExtra, lines, view, barrierWorn: answers?.crawl_vapor_barrier?.value === 'Needs Attention' });
}
