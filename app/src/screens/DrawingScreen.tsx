import { useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from 'react';
import {
  computeSection, countsExterior, detachedSpot, exteriorLf, needsOverrideReview, placedVertices, totals,
  type AreaType, type Point, type Section, type Wall,
  touchingLf,
} from '../lib/footprint';
import { clampScale, clampTextFt, crewDrawing, isIconMark, ICON_SCALE_MAX, WORK_CHOICES, ICON_SCALE_MIN, drawingProblems, fillBetweenBeams, duplicateMark, REPEAT_SPACINGS, repeatDir, repeatMark, isStraightKind, straighten, GROUPS, isAreaKind, isLineKind, kindInfo, MARK_KINDS, numberedMarks, productCounts, resizeText, textFtForHandle, TEXT_FT, type Mark, type MarkKind } from '../lib/crewMarks';
import { addCorner, moveCorner, removeCorner } from '../lib/shapeEdit';
import PlanEditor, { MarkIcon, type Hide, type ToPt } from '../components/PlanEditor';
import DragDraw from '../components/DragDraw';
import SketchImport from '../components/SketchImport';
import { extraToWalls, type SketchExtra } from '../lib/sketchImport';
import { drawingTitle, sendToCompanyCam, type CcSend } from '../lib/drawingImage';

type CcCustomer = { first_name?: string; last_name?: string; address?: string; city?: string };
/** Send to CompanyCam (Nathan 2026-12-21): the drawing as a picture on this home's CompanyCam job, any time. */
function CompanyCamSend({ sections, customer, rep }: { sections: Section[]; customer?: CcCustomer; rep?: string }) {
  const [st, setSt] = useState<{ busy?: boolean; done?: CcSend; err?: string }>({});
  if (!sections.some(s => s.walls.length)) return null;
  const go = async () => {
    const map = crewDrawing(sections, sectionIsExtra);
    if (!map) return;
    setSt({ busy: true });
    try { setSt({ done: await sendToCompanyCam(map, drawingTitle(customer ?? {}, rep ?? ''), customer?.address ?? '', customer?.city ?? '') }); }
    catch (e) { setSt({ err: (e as Error).message }); }
  };
  return (
    <div className="cc-send">
      <button onClick={go} disabled={st.busy}>{st.busy ? 'Sending…' : '📷 Send drawing to CompanyCam'}</button>
      {st.done && 'sent' in st.done && <span className="small"> Added to {st.done.project.url ? <a href={st.done.project.url} target="_blank" rel="noreferrer">{st.done.project.name || 'the CompanyCam job'}</a> : (st.done.project.name || 'the CompanyCam job')} as a photo tagged Drawing.</span>}
      {st.done && 'held' in st.done && <span className="small muted"> {st.done.note}</span>}
      {st.err && <span className="small warn"> {st.err}</span>}
      {!st.done && !st.err && <p className="small muted">Adds the drawing (lengths, marks and notes) as a photo on this home's CompanyCam job for the crew. Each tap adds a new copy. Signed proposals send theirs on their own. Draw on it or add notes in CompanyCam.</p>}
    </div>
  );
}

const DIRS: { label: string; deg: number }[] = [
  { label: '→', deg: 0 }, { label: '↓', deg: 90 }, { label: '←', deg: 180 }, { label: '↑', deg: 270 },
];
const AREA_TYPES: AreaType[] = ['crawlspace', 'basement', 'slab', 'attic', 'porch', 'other'];

export const newSection = (n: number): Section => ({
  id: crypto.randomUUID(), label: n === 1 ? 'Main house' : `Section ${n}`,
  areaType: 'crawlspace', includeInTotals: true, walls: [],
});

/** Quick names for a building that doesn't touch the house (Nathan 2026-12-21). */
export const DETACHED_NAMES = ['Detached garage', 'Shed', 'Workshop', 'Pool house', 'Barn', 'Carport', 'Other building'];

/** A detached garage, shed or other outbuilding: drawn off to the side of the house, not crawl space, and its whole
 *  outside line counts toward the exterior perimeter (termite treatment) unless the rep unchecks it. */
export const newDetached = (sections: Section[], label = 'Detached garage'): Section => ({
  ...newSection(sections.length + 1), label, areaType: 'slab', includeInTotals: false, exterior: true,
  detached: true, sharedWallLf: null, origin: detachedSpot(sections),
});

/** True when a sketch extra's box doesn't touch the house's outline box (a detached garage on the assessor card). */
export function extraIsDetached(x: SketchExtra, house: Wall[]) {
  if (x.offset_x_ft == null || x.offset_y_ft == null || !house.length) return false;
  const pts = placedVertices({ walls: house });
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const gapX = Math.max(Math.min(...xs) - (x.offset_x_ft + x.width_ft), x.offset_x_ft - Math.max(...xs));
  const gapY = Math.max(Math.min(...ys) - (x.offset_y_ft + x.depth_ft), x.offset_y_ft - Math.max(...ys));
  return Math.max(gapX, gapY) > 1;
}

/** The wall a sketch extra shares with the house: its depth when it sits off the left or right side, else its width. */
function sharedWall(x: SketchExtra, house: Wall[]) {
  if (x.offset_x_ft == null || x.offset_y_ft == null) return x.width_ft;
  const xs = placedVertices({ walls: house }).map(p => p.x);
  const onSide = Math.abs(x.offset_x_ft - Math.max(...xs)) < 1 || Math.abs(x.offset_x_ft + x.width_ft - Math.min(...xs)) < 1;
  return onSide ? x.depth_ft : x.width_ft;
}

/** Garages, porches, stoops and decks: on the drawing, but not crawl space. */
export const sectionIsExtra = (s: Section) => s.areaType === 'porch' || (!s.includeInTotals && s.areaType !== 'attic');

export default function DrawingScreen({ sections, setSections: setSectionsRaw, customer, rep: repName }: {
  sections: Section[]; setSections: Dispatch<SetStateAction<Section[]>>; customer?: CcCustomer; rep?: string;
}) {
  // Undo for everything on the drawing (Nathan 2026-12-14): walls, marks, text, sections. Changes within a moment of
  // each other (one drag, one word typed) undo together.
  const history = useRef<Section[][]>([]);
  const future = useRef<Section[][]>([]); // Redo (Nathan 2026-12-21): what Undo took back, until something new is drawn
  const lastChange = useRef(0);
  const [, setUndoCount] = useState(0);
  const setSections: Dispatch<SetStateAction<Section[]>> = v => {
    const now = Date.now();
    if (now - lastChange.current > 700) { history.current = [...history.current.slice(-49), sections]; setUndoCount(c => c + 1); }
    future.current = [];
    lastChange.current = now;
    setSectionsRaw(v);
  };
  const undo = () => {
    const prev = history.current.pop(); if (!prev) return;
    future.current = [...future.current, sections];
    lastChange.current = 0; setUndoCount(c => c + 1);
    setSectionsRaw(prev); setPending([]); setSelected(null); setSelCorner(null);
  };
  const redo = () => {
    const next = future.current.pop(); if (!next) return;
    history.current = [...history.current, sections];
    lastChange.current = 0; setUndoCount(c => c + 1);
    setSectionsRaw(next); setPending([]); setSelected(null); setSelCorner(null);
  };
  const canUndo = history.current.length > 0, canRedo = future.current.length > 0;
  // Two fingers tapped = Undo, three = Redo, as in Procreate (Nathan 2026-12-21). The buttons stay too.
  const screenRef = useRef<HTMLDivElement>(null);
  const undoRef = useRef(undo), redoRef = useRef(redo);
  undoRef.current = undo; redoRef.current = redo;
  useEffect(() => {
    const el = screenRef.current; if (!el) return;
    let t0 = 0, most = 0, moved = false, start = new Map<number, { x: number; y: number }>();
    const onStart = (e: TouchEvent) => {
      if (!most) { t0 = Date.now(); moved = false; start = new Map(); }
      for (const t of Array.from(e.changedTouches)) start.set(t.identifier, { x: t.clientX, y: t.clientY });
      most = Math.max(most, e.touches.length);
    };
    const onMove = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) { const a = start.get(t.identifier); if (a && Math.hypot(t.clientX - a.x, t.clientY - a.y) > 12) moved = true; }
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length) return;
      if (!moved && Date.now() - t0 < 350) { if (most === 2) undoRef.current(); else if (most === 3) redoRef.current(); }
      most = 0;
    };
    el.addEventListener('touchstart', onStart, { passive: true }); el.addEventListener('touchmove', onMove, { passive: true });
    el.addEventListener('touchend', onEnd); el.addEventListener('touchcancel', onEnd);
    return () => { el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove); el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd); };
  }, []);
  const [activeIdRaw, setActiveId] = useState(sections[0].id);
  const activeId = sections.some(s => s.id === activeIdRaw) ? activeIdRaw : sections[0].id; // undo can remove a section
  const [len, setLen] = useState('');
  const [dir, setDir] = useState(0);
  type Mode = 'pad' | 'drag' | 'box' | 'shape' | 'mark';
  const [mode, setModeState] = useState<Mode>(() => {
    try { return localStorage.getItem('talent.drawMode') === 'drag' ? 'drag' : 'pad'; } catch { return 'pad'; }
  });
  const setMode = (m: Mode) => {
    setModeState(m); setPending([]); setSelected(null); setSelCorner(null);
    if (m === 'mark' && mode !== 'mark') setMarkKind(null);
    if (m === 'pad' || m === 'drag') try { localStorage.setItem('talent.drawMode', m); } catch { /* ignore */ }
  };
  // Nothing picked (null) = taps select and drags move; nothing new is added (Nathan 2026-12-21: accidental taps kept
  // adding the last product). Opening Marks starts with nothing picked; tap a product to pick it, tap it again to stop.
  // Show / hide while drawing (Nathan 2026-12-21, like ArcSite layers). Kept on this iPad; the proposal shows everything.
  const [hide, setHideState] = useState<Hide>(() => { try { return JSON.parse(localStorage.getItem('talent.hide') ?? '{}') as Hide; } catch { return {}; } });
  const toggleHide = (k: keyof Hide) => setHideState(h => { const n = { ...h, [k]: !h[k] }; try { localStorage.setItem('talent.hide', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const [markKind, setMarkKind] = useState<MarkKind | null>(null);
  const [pending, setPending] = useState<Point[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [selCorner, setSelCorner] = useState<number | null>(null);
  const toPtRef = useRef<ToPt | null>(null);
  const [dragKind, setDragKind] = useState<MarkKind | null>(null); // dragging an icon from the palette

  const active = sections.find(s => s.id === activeId)!;
  const result = useMemo(() => computeSection(active), [active]);
  const sum = useMemo(() => totals(sections), [sections]);

  // An addition drawn against the house shares that wall (Ricky 2026-12-22): measure it from the drawing unless the rep typed one.
  useEffect(() => {
    const fix = sections.map((s, i) => {
      if (i === 0 || s.detached || !s.walls.length || (s.sharedWallLf != null && !s.sharedAuto)) return s;
      const lf = touchingLf(s, sections);
      if (lf === (s.sharedWallLf ?? 0) && (s.sharedAuto || !lf)) return s;
      return lf ? { ...s, sharedWallLf: lf, sharedAuto: true } : { ...s, sharedWallLf: null, sharedAuto: undefined };
    });
    if (fix.some((s, i) => s !== sections[i])) setSectionsRaw(fix);
  }, [sections, setSectionsRaw]);
  const update = (patch: Partial<Section>) =>
    setSections(ss => ss.map(s => (s.id === activeId ? { ...s, ...patch } : s)));

  const addWall = () => {
    const n = parseFloat(len);
    if (!(n > 0)) return;
    update({ walls: [...active.walls, { lengthFt: n, dirDeg: dir }] });
    setLen('');
  };

  // Products and findings: pins go on the section being edited. Lines (beams, joists, drain lines, fences) finish on
  // the second tap, no Finish button (Nathan 2026-12-11); a bend is a new line from the end of the last one.
  // Boxes (Inaccessible area, pool, deck...): press and drag corner to corner, or tap two opposite corners.
  const addMark = (m: Omit<Mark, 'id'>) => {
    const id = crypto.randomUUID();
    update({ marks: [...(active.marks ?? []), { ...m, id, ...(m.kind === 'beam' ? { count: 1 } : {}) }] });
    return id;
  };
  const patchMark = (id: string, p: Partial<Mark> | null) => setSections(ss => ss.map(s => !s.marks?.some(m => m.id === id) ? s
    : { ...s, marks: p ? s.marks.map(m => (m.id === id ? { ...m, ...p } : m)) : s.marks.filter(m => m.id !== id) }));
  const placeAt = (kind: MarkKind, pIn: Point) => {
    let p = pIn;
    setSelected(null);
    if (isStraightKind(kind) && pending.length === 1 && kind === markKind) p = straighten(pending[0], p);
    if (isAreaKind(kind)) {
      if (pending.length === 1 && kind === markKind) { setSelected(addMark({ kind, pts: [pending[0], p] })); setPending([]); }
      else { setMarkKind(kind); setPending([p]); }
    } else if (isLineKind(kind)) {
      if (kind !== markKind || !pending.length) { setMarkKind(kind); setPending([p]); }
      else if (Math.hypot(p.x - pending[0].x, p.y - pending[0].y) >= 0.5) { setSelected(addMark({ kind, pts: [pending[0], p] })); setPending([]); }
    } else {
      setSelected(addMark({ kind, pts: [p], ...(kind === 'text' ? { note: '', textFt: TEXT_FT } : {}) }));
      if (kind === 'door') setMarkKind(beforeDoor.current); // the door is a one-off: the next tap goes back to what the rep had
    }
  };
  // Crawl space door has its own button by the drawing (Nathan 2026-12-11): one tap, then tap the wall (or drag it there).
  const beforeDoor = useRef<MarkKind | null>(null);
  const armDoor = () => {
    if (markKind !== 'door') beforeDoor.current = markKind;
    setModeState('mark'); setMarkKind('door'); setPending([]); setSelected(null);
  };
  const onTap = (p: Point) => { if (markKind) placeAt(markKind, p); else setSelected(null); };
  // Dragging one end of a beam or joist keeps it straight across or up and down.
  const moveMark = (id: string, idx: number, p: Point) => setSections(ss => ss.map(s => !s.marks?.some(m => m.id === id) ? s
    : { ...s, marks: s.marks.map(m => (m.id !== id ? m : { ...m, pts: m.pts.map((q, i) => (i !== idx ? q
      : isStraightKind(m.kind) && m.pts.length === 2 ? straighten(m.pts[1 - i], p) : p)) })) }));
  const resizeMark = (id: string, ft: number) => setSections(ss => ss.map(s => !s.marks?.some(m => m.id === id) ? s
    : { ...s, marks: s.marks.map(m => (m.id === id ? { ...m, ...resizeText(m, ft) } : m)) }));
  const onResize = (id: string, p: Point) => { const m = marks.find(k => k.id === id); if (m) resizeMark(id, textFtForHandle(m, p)); };
  const addBox = (a: Point, b: Point) => { if (!markKind) return; setSelected(addMark({ kind: markKind, pts: [a, b] })); setPending([]); };
  const addLine = (a: Point, b: Point) => { if (!markKind) return; setSelected(addMark({ kind: markKind, pts: [a, isStraightKind(markKind) ? straighten(a, b) : b] })); setPending([]); };
  // Duplicate the selected mark beside itself and select the copy, ready to drag (Nathan 2026-12-21).
  // Rows (Nathan 2026-12-21): more of the selected joist, beam or pier at a set spacing. One Undo takes them all back.
  const [rep, setRep] = useState<{ id: string; count: string; spacing: number; custom: string; dir: number } | null>(null);
  /** Touch-and-hold menu on a mark (Nathan 2026-12-21): Duplicate / Repeat / Delete right at the finger. */
  const [hold, setHold] = useState<{ id: string; x: number; y: number; below: boolean } | null>(null);
  const repGhosts = (() => {
    if (!rep || rep.id !== selected) return [];
    const m = sections.flatMap(x => x.marks ?? []).find(k => k.id === rep.id), n = parseInt(rep.count, 10), sp = rep.custom.trim() ? parseFloat(rep.custom) / 12 : rep.spacing;
    return m && n > 0 && sp > 0 ? repeatMark(m, n, sp, rep.dir) : [];
  })();
  const addRows = () => {
    if (!rep) return;
    const owner = sections.find(s => s.marks?.some(m => m.id === rep.id)); const m = owner?.marks?.find(k => k.id === rep.id);
    const n = parseInt(rep.count, 10), sp = rep.custom.trim() ? parseFloat(rep.custom) / 12 : rep.spacing;
    if (!owner || !m || !(n > 0) || !(sp > 0)) return;
    const copies = repeatMark(m, n, sp, rep.dir).map(c => ({ ...c, id: crypto.randomUUID() }));
    setSections(ss => ss.map(s => (s.id === owner.id ? { ...s, marks: [...(s.marks ?? []), ...copies] } : s)));
    setRep(null); setSelected(null);
  };
  /** Fill joists from the selected beam to the next beam beside it (Nathan 2026-12-21). */
  const fillJoists = (id: string, spacingFt: number) => {
    const owner = sections.find(s => s.marks?.some(m => m.id === id)); const m = owner?.marks?.find(k => k.id === id);
    if (!owner || !m) return;
    const beams = sections.flatMap(s => s.marks ?? []).filter(k => k.kind === 'beam' && k.id !== id);
    const lines = fillBetweenBeams(m, beams, spacingFt);
    if (!lines?.length) { setFillNote('No straight beam beside this one to fill to. Draw the next beam first.'); return; }
    const joists: Mark[] = lines.map(pts => ({ id: crypto.randomUUID(), kind: 'joist', pts }));
    setSections(ss => ss.map(s => (s.id === owner.id ? { ...s, marks: [...(s.marks ?? []), ...joists] } : s)));
    setFillNote(`Added ${joists.length} joists.`);
  };
  const [fillNote, setFillNote] = useState<string | null>(null);
  useEffect(() => { if (selected) setFillNote(null); }, [selected]);
  const duplicate = (id: string) => {
    const owner = sections.find(s => s.marks?.some(m => m.id === id)); const m = owner?.marks?.find(k => k.id === id);
    if (!owner || !m) return;
    const copy = { ...duplicateMark(m), id: crypto.randomUUID() };
    setSections(ss => ss.map(s => (s.id === owner.id ? { ...s, marks: [...(s.marks ?? []), copy] } : s)));
    setSelected(copy.id);
  };
  // A section name on the drawing (e.g. "garage (Garage)" from an assessor sketch) becomes text the rep can reword,
  // resize and move (Nathan 2026-12-14). The section keeps its name; only the words on the drawing change.
  const nameToText = (sectionId: string, at: Point, ft: number) => {
    const sec = sections.find(s => s.id === sectionId); if (!sec) return;
    const id = crypto.randomUUID(), textFt = clampTextFt(ft);
    setSections(ss => ss.map(s => (s.id === sectionId ? { ...s, nameHidden: true, marks: [...(s.marks ?? []), { id, kind: 'text' as const, pts: [{ x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 }], note: sec.label ?? '', textFt }] } : s)));
    setMarkKind('text'); setSelected(id);
  };
  // Drag-to-draw off a corner or wall (Nathan 2026-12-14): an empty section starts there; otherwise a new section does.
  const branch = (start: Point, wall: Wall) => {
    if (!active.walls.length) { update({ origin: start, walls: [wall] }); return; }
    // Off a detached building, the new piece belongs to that building (a lean-to), not to the house's crawl space.
    const like = active.detached ? { label: `${active.label ?? 'Building'} add-on`, areaType: active.areaType, includeInTotals: active.includeInTotals, exterior: active.exterior, detached: true } : {};
    const s = { ...newSection(sections.length + 1), ...like, origin: start, walls: [wall] };
    setSections(ss => [...ss, s]); setActiveId(s.id);
  };
  // Box tool (Nathan 2026-12-21, like ArcSite's Rectangle and Xactimate's rooms): one drag makes four walls. An empty
  // section takes it; otherwise it becomes a new section there (a detached building's add-on stays detached).
  const boxWalls = (w: number, h: number): Wall[] => [{ lengthFt: w, dirDeg: 0 }, { lengthFt: h, dirDeg: 90 }, { lengthFt: w, dirDeg: 180 }, { lengthFt: h, dirDeg: 270 }];
  const addBoxShape = (at: Point, w: number, h: number) => {
    if (!active.walls.length) { update({ origin: at, walls: boxWalls(w, h) }); return; }
    const like = active.detached ? { label: `${active.label ?? 'Building'} add-on`, areaType: active.areaType, includeInTotals: active.includeInTotals, exterior: active.exterior, detached: true } : {};
    const s = { ...newSection(sections.length + 1), ...like, origin: at, walls: boxWalls(w, h) };
    setSections(ss => [...ss, s]); setActiveId(s.id);
  };
  // Tyler 2026-12-15: slide the whole section (foundation walls) in Edit shape; lengths stay the same.
  const secOrigin0 = useRef<Point | null>(null);
  const moveSection = (dx: number, dy: number, end?: boolean) => {
    if (end) { secOrigin0.current = null; return; }
    if (!secOrigin0.current) secOrigin0.current = active.origin ?? { x: 0, y: 0 };
    update({ origin: { x: secOrigin0.current.x + dx, y: secOrigin0.current.y + dy } });
  };
  const marks = numberedMarks(sections);
  const counts = productCounts(sections);
  const sel = marks.find(m => m.id === selected) ?? null;

  // Drag an icon from the palette and drop it on the drawing (a plain tap just picks it).
  const paletteDown = (kind: MarkKind) => (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId); setDragKind(kind);
  };
  const paletteUp = (kind: MarkKind) => (e: PointerEvent<HTMLButtonElement>) => {
    setDragKind(null);
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('svg.footprint');
    const p = over ? toPtRef.current?.(e) : null;
    if (p) placeAt(kind, p);
    else { setMarkKind(markKind === kind ? null : kind); setPending([]); } // tapping the picked one again lets go of it
  };

  const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));

  const applySketch = (walls: Wall[], extras: SketchExtra[]) => {
    if (active.walls.length && !confirm(`Replace the ${active.walls.length} walls already drawn in "${active.label}"?`)) return;
    const added: Section[] = extras.map((x, i) => {
      const detached = extraIsDetached(x, walls);
      return {
        ...newSection(sections.length + 1 + i), label: (detached ? 'detached ' : '') + (x.label && x.label !== x.kind ? `${x.kind} (${x.label})` : x.kind),
        areaType: detached ? 'slab' : 'porch', includeInTotals: false, walls: extraToWalls(x), exterior: true,
        sharedWallLf: detached ? null : sharedWall(x, walls), ...(detached ? { detached: true } : {}),
        origin: x.offset_x_ft != null && x.offset_y_ft != null ? { x: x.offset_x_ft, y: x.offset_y_ft } : null,
      };
    });
    setSections(ss => [...ss.map(s => (s.id === activeId ? { ...s, walls, overridePerimeterLf: null, overrideAreaSf: null } : s)), ...added]);
  };

  const doorMissing = drawingProblems(sections);
  return (
    <div className="screen" ref={screenRef}>
      {doorMissing.length > 0 && <ul className="warn small">{doorMissing.map(d => <li key={d}>{d} You can't go on until this is done.</li>)}</ul>}
      {/* Tyler 2026-12-15: a slab home has no crawl space door. One tap sets the crawl space sections to slab. */}
      {doorMissing.some(d => d.includes('crawl space door')) && (
        <button className="small" onClick={() => setSections(ss => ss.map(s => (s.areaType === 'crawlspace' ? { ...s, areaType: 'slab' as AreaType } : s)))}>
          No crawl space: this home is on a slab
        </button>
      )}
      <h2>Foundation drawing</h2>

      <div className="tabs">
        {sections.map(s => (
          <button key={s.id} className={s.id === activeId ? 'tab active' : 'tab'} onClick={() => setActiveId(s.id)}>
            {s.label}
          </button>
        ))}
        <button className="tab add" title="A part of the house: addition, attached garage, porch, stoop" onClick={() => {
          const s = newSection(sections.length + 1);
          setSections([...sections, s]); setActiveId(s.id);
        }}>+ Section</button>
        {/* Nathan 2026-12-21: a detached garage or shed (termite treatment) has its own spot beside the house. */}
        <button className="tab add" onClick={() => {
          const s = newDetached(sections);
          setSections([...sections, s]); setActiveId(s.id); setPending([]); setSelected(null); setSelCorner(null);
          if (mode === 'shape' || mode === 'mark') setMode('drag');
        }}>+ Detached garage / shed</button>
      </div>
      {/* Tyler 2026-12-15: start a drawing over, or throw away a section. Undo brings it back. */}
      <div className="chips" style={{ margin: '4px 0' }}>
        <button className="small" disabled={!active.walls.length && !(active.marks ?? []).length} onClick={() => {
          if (!confirm(`Erase everything drawn in "${active.label}" (walls and marks) and start it over? Undo brings it back.`)) return;
          update({ walls: [], marks: [], origin: null, overridePerimeterLf: null, overrideAreaSf: null, nameHidden: false });
          setPending([]); setSelected(null); setSelCorner(null);
        }}>Start this section over</button>
        {sections.length > 1 && activeId !== sections[0].id && (
          <button className="small" onClick={() => {
            if (!confirm(`Delete the section "${active.label}"? Undo brings it back.`)) return;
            setSections(ss => ss.filter(s => s.id !== activeId)); setActiveId(sections[0].id);
            setPending([]); setSelected(null); setSelCorner(null);
          }}>Delete this section</button>
        )}
      </div>

      <div className="row">
        <label>Name <input value={active.label ?? ''} onChange={e => update({ label: e.target.value })} /></label>
        <label>Type
          <select value={active.areaType} onChange={e => update({ areaType: e.target.value as AreaType })}>
            {AREA_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={active.includeInTotals} onChange={e => update({ includeInTotals: e.target.checked })} />
          Crawl space / interior totals
        </label>
        {active.areaType !== 'attic' && (
          <label className="check">
            <input type="checkbox" checked={countsExterior(active)} onChange={e => update({ exterior: e.target.checked })} />
            Exterior perimeter
          </label>
        )}
        {sections[0].id !== activeId && active.areaType !== 'attic' && (
          <label className="check">
            <input type="checkbox" checked={!!active.detached} onChange={e => update(e.target.checked
              ? { detached: true, sharedWallLf: null, includeInTotals: false, ...(active.walls.length ? {} : { origin: detachedSpot(sections.filter(s => s.id !== activeId)) }) }
              : { detached: false })} />
            Detached (doesn't touch the house)
          </label>
        )}
        {active.areaType !== 'attic' && countsExterior(active) && sections[0].id !== activeId && !active.detached && (
          <label>Wall shared with house (ft)
            <input inputMode="decimal" style={{ width: 70 }} value={active.sharedWallLf ?? ''}
              onChange={e => update({ sharedWallLf: numOrNull(e.target.value), sharedAuto: false })} />
            {active.sharedAuto && <span className="muted small"> measured from the drawing</span>}
          </label>
        )}
      </div>
      {active.detached && (
        <div className="chips" style={{ margin: '4px 0' }}>
          {DETACHED_NAMES.map(n => (
            <button key={n} className={active.label === n ? 'opt active' : 'opt'} onClick={() => update({ label: n })}>{n}</button>
          ))}
        </div>
      )}
      {active.detached ? (
        <p className="muted small" style={{ marginTop: 0 }}>
          This building adds {exteriorLf(active)} lf to the exterior perimeter{countsExterior(active) ? ' (termite treatment)' : ''}{active.includeInTotals ? ' and counts toward the crawl space' : ', not to the crawl space'}.
          {' '}{active.walls.length ? 'To move it, use Edit shape and drag the inside of the building.' : 'Press where it sits on the lot, away from the house, and drag out its first wall. It will not snap onto the house.'}
          {countsExterior(active) ? ' Not treating it? Uncheck Exterior perimeter.' : ''}
        </p>
      ) : active.areaType !== 'attic' && (
        <p className="muted small" style={{ marginTop: 0 }}>
          This section adds {exteriorLf(active)} lf to the exterior perimeter{active.includeInTotals ? ' and counts toward the crawl space' : ', not to the crawl space'}.
          {' '}Attached garages, porches and stoops: check Exterior perimeter only, and enter the wall they share with the house. A shed or garage that doesn't touch the house: use <strong>+ Detached garage / shed</strong>.
        </p>
      )}

      <SketchImport onUse={applySketch} />

      <div className="chips" style={{ marginBottom: 8 }}>
        <button className={mode === 'pad' ? 'opt active' : 'opt'} onClick={() => setMode('pad')}>Arrow pad</button>
        <button className={mode === 'drag' ? 'opt active' : 'opt'} onClick={() => setMode('drag')}>Drag to draw</button>
        <button className={mode === 'box' ? 'opt active' : 'opt'} onClick={() => setMode('box')} title="Drag corner to corner for a whole rectangle">▭ Box</button>
        <button className={mode === 'shape' ? 'opt active' : 'opt'} onClick={() => setMode('shape')} disabled={active.walls.length < 2}>Edit shape</button>
        <button className="opt undo-btn" onClick={undo} disabled={!canUndo} title="Undo the last change to the drawing (or tap with two fingers)">↶ Undo</button>
        <button className="opt undo-btn" onClick={redo} disabled={!canRedo} title="Redo what Undo took back (or tap with three fingers)">↷ Redo</button>
        {/* Tyler 2026-12-14 couldn't find where to mark damaged lumber: the marks button now says what is in it and stands out. */}
        <button className={mode === 'mark' ? 'opt active marks-btn' : 'opt marks-btn'} onClick={() => setMode('mark')}>✏️ Marks: damage, lumber, notes, text{marks.length ? ` (${marks.length})` : ''}</button>
        <button className={`door-btn${mode === 'mark' && markKind === 'door' ? ' active' : ''}${dragKind === 'door' ? ' dragging' : ''}`}
          onPointerDown={e => { if (mode === 'mark') paletteDown('door')(e); }}
          onPointerUp={e => { if (mode === 'mark') { if (markKind !== 'door') beforeDoor.current = markKind; paletteUp('door')(e); } else armDoor(); }}
          onPointerCancel={() => setDragKind(null)}>
          <svg viewBox="-12 -12 24 24" width="24" height="24" aria-hidden="true"><MarkIcon kind="door" x={0} y={0} r={9} sw={1.5} /></svg>
          Crawl space door
        </button>
      </div>
      <div className="chips show-chips" role="group" aria-label="Show on the drawing">
        <span className="small">Show:</span>
        {([['lengths', 'Lengths'], ['marks', 'Marks'], ['text', 'Text'], ['others', 'Other sections']] as [keyof Hide, string][]).map(([k, label]) => (
          <button key={k} className={hide[k] ? 'opt' : 'opt active'} aria-pressed={!hide[k]} onClick={() => toggleHide(k)}>{hide[k] ? '○' : '●'} {label}</button>
        ))}
        {Object.values(hide).some(Boolean) && <span className="muted small">Hidden only while you draw; the proposal shows everything.</span>}
      </div>
      {mode !== 'mark' && active.walls.length >= 3 && (
        <p className="marks-hint small">Walls done? Tap <strong>✏️ Marks</strong> to show damaged lumber, damage, rot, beams, joists, piers, notes and your own text on the drawing.</p>
      )}
      {mode === 'mark' && markKind === 'door' && <p className="door-hint">Tap the wall where the crawl space door is.</p>}

      {mode === 'shape' ? (<>
        <p className="muted small" style={{ marginTop: 0 }}>Press inside the shape and drag to move the whole section (lengths stay the same). Press and drag any corner to move it. Tap a <strong>+</strong> in the middle of a wall to add a corner there (for bump-outs), then drag it. Tap a corner to select it.</p>
        <PlanEditor hide={hide} sections={sections} activeId={activeId} mode="shape"
          onCorner={(i, p) => update(moveCorner(active, i, p))} onAddCorner={w => update(addCorner(active, w))}
          selCorner={selCorner} onSelectCorner={setSelCorner} onMoveSection={moveSection} />
        <div className="chips">
          <button disabled={selCorner == null} onClick={() => { if (selCorner != null) update(removeCorner(active, selCorner)); setSelCorner(null); }}>Remove selected corner</button>
        </div>
      </>) : mode === 'mark' ? (<>
        <p className="muted small" style={{ marginTop: 0 }}>Drag an icon onto the drawing, or tap an icon and then tap the drawing. The picked icon keeps adding until you tap it again or tap <strong>Select / move</strong>; with nothing picked, taps only select and drags only move. Dragging the empty drawing with one finger slides it. Beams and joists go only straight across or straight up and down. Press and drag anything to move it (press the middle of a line or box to move the whole thing, its ends to stretch it); tap it to select it, and tap Done to let go of it. Tapping right beside an icon picks it instead of adding another. Beams, joists, damaged lumber, drain lines and fences: press at the start and drag to the end in any direction, or tap the start, then the end. Ends land right on a pier, beam, house corner or wall when you are close. Inaccessible area, pool, deck, driveway, shed: press and drag from one corner to the opposite corner. Exclusion: drop a red X where a rodent entry point gets sealed or a vent gets screened, and add a note. Type text: tap where it goes and type; drag it to move it, and drag its corner square to make it bigger or smaller. To change the words, size or spot of a name on the drawing (like the garage or porch from an assessor sketch), tap the name. To make an icon bigger or smaller, tap it and use Icon size. Two fingers zoom and slide the drawing. Notes and text show on the customer's proposal and the crew map.</p>
        <div className="chips mark-picked">
          <button className={markKind == null ? 'opt active' : 'opt'} onClick={() => { setMarkKind(null); setPending([]); }}>👆 Select / move (add nothing)</button>
          {markKind && <span className="small">Adding: <strong>{kindInfo(markKind).label}</strong>. Tap it again, or Select / move, to stop adding.</span>}
          {!markKind && <span className="muted small">Pick a product below to add it. Taps on the drawing now only select and move.</span>}
        </div>
        {/* Sideways iPad (Nathan 2026-12-21): the products sit in a column right of the drawing, like ArcSite. */}
        <div className="mark-split">
        <div className="palette">
          {GROUPS.map(g => (
            <div key={g} className="palette-group">
              <div className="palette-title">{g}</div>
              <div className="palette-items">
                {MARK_KINDS.filter(k => k.group === g && k.kind !== 'door').map(k => (
                  <button key={k.kind} className={`palette-item${markKind === k.kind ? ' active' : ''}${dragKind === k.kind ? ' dragging' : ''}`}
                    onPointerDown={paletteDown(k.kind)} onPointerUp={paletteUp(k.kind)} onPointerCancel={() => setDragKind(null)}>
                    <svg viewBox="-12 -12 24 24" width="26" height="26" aria-hidden="true">
                      <defs><pattern id="pal-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#9ca3af" strokeWidth="1.2" /></pattern></defs>
                      {k.shape === 'line' && !k.letter ? <line x1="-10" y1="6" x2="10" y2="-6" stroke={k.color} strokeWidth={k.kind === 'beam' ? 5 : 3} strokeDasharray={k.solid ? undefined : '4 2'} />
                        : k.shape === 'x' ? <g stroke={k.color} strokeWidth={4} strokeLinecap="round"><line x1="-8" y1="-8" x2="8" y2="8" /><line x1="8" y1="-8" x2="-8" y2="8" /></g>
                        : k.shape === 'area' ? <rect x="-10" y="-8" width="20" height="16" fill={k.fill ?? 'url(#pal-hatch)'} stroke={k.color} strokeDasharray={k.fill ? undefined : '3 2'} />
                        : k.shape === 'text' ? <text x="0" y="1" fontSize="18" fontWeight="700" textAnchor="middle" dominantBaseline="central" fill={k.color}>T</text>
                        : <MarkIcon kind={k.kind} x={0} y={0} r={9} n={k.numbered ? 1 : undefined} sw={1.5} />}
                    </svg>
                    <span>{k.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <PlanEditor hide={hide} sections={sections} activeId={activeId} mode="mark" pending={pending} toPtRef={toPtRef}
          placing={!markKind ? 'none' : isLineKind(markKind) ? 'line' : isAreaKind(markKind) ? 'area' : 'pin'} onBox={addBox}
          lineKind={markKind && isLineKind(markKind) ? markKind : null} straight={isStraightKind(markKind)}
          onTap={onTap} onMove={moveMark} onResize={onResize} selected={selected} onSelect={setSelected} onLine={addLine} onNameTap={nameToText}
          onMoveWhole={(id, pts) => patchMark(id, { pts })} ghosts={repGhosts}
          onHold={(id, at) => { const r = screenRef.current?.getBoundingClientRect(); setSelected(id); setHold({ id, x: at.x - (r?.left ?? 0), y: at.y - (r?.top ?? 0), below: at.y < 280 }); }} />
        </div>
        {hold && (() => {
          const m = sections.flatMap(x => x.marks ?? []).find(x => x.id === hold.id);
          if (!m) return null;
          const close = () => setHold(null);
          return (<>
            <div className="hold-scrim" onClick={close} onPointerDown={e => e.stopPropagation()} />
            <div className={hold.below ? 'hold-menu below' : 'hold-menu'} role="menu" style={{ left: hold.x, top: hold.y }}>
              <strong className="small">{kindInfo(m.kind).label}</strong>
              {m.kind !== 'door' && <button role="menuitem" onClick={() => { duplicate(m.id); close(); }}>Duplicate</button>}
              {m.kind !== 'door' && m.kind !== 'text' && <button role="menuitem" onClick={() => { setSelected(m.id); setRep({ id: m.id, count: '4', spacing: m.kind === 'joist' ? 16 / 12 : 8, custom: '', dir: repeatDir(m) }); close(); }}>Repeat…</button>}
              <button role="menuitem" onClick={() => { setSelected(m.id); close(); }}>Edit / note</button>
              <button role="menuitem" className="danger" onClick={() => { patchMark(m.id, null); setSelected(null); close(); }}>Delete</button>
            </div>
          </>);
        })()}
        {markKind && (isLineKind(markKind) || isAreaKind(markKind)) && pending.length > 0 && (
          <div className="chips">
            <span className="small">{isAreaKind(markKind) ? 'Now tap the opposite corner.' : `Now tap where the ${kindInfo(markKind).label.toLowerCase()} ends.`}</span>
            <button onClick={() => setPending([])}>Cancel</button>
          </div>
        )}
        {sel && sel.kind === 'text' && (
          <div className="card mark-edit">
            <div className="row-between"><strong>Text on the drawing</strong>
              <span><button onClick={() => setSelected(null)}>Done</button> <button onClick={() => { patchMark(sel.id, null); setSelected(null); }}>Delete</button></span></div>
            <textarea autoFocus rows={2} placeholder="Type what should show on the drawing (e.g. Sump pit here, standing water 2 in.)" value={sel.note ?? ''}
              onChange={e => patchMark(sel.id, { note: e.target.value })} />
            <div className="chips">
              <span className="small">Size</span>
              <button aria-label="Smaller text" onClick={() => resizeMark(sel.id, clampTextFt((sel.textFt ?? TEXT_FT) / 1.25))}>A−</button>
              <button aria-label="Bigger text" onClick={() => resizeMark(sel.id, clampTextFt((sel.textFt ?? TEXT_FT) * 1.25))}>A+</button>
              <span className="muted small">Or drag the corner square on the drawing. Drag the text to move it.</span>
            </div>
          </div>
        )}
        {sel && sel.kind !== 'text' && (
          <div className="card mark-edit">
            <div className="row-between"><strong>{sel.n ? `${sel.n}. ` : ''}{kindInfo(sel.kind).label}</strong>
              <span><button onClick={() => setSelected(null)}>Done</button> {sel.kind !== 'door' && <button onClick={() => duplicate(sel.id)}>Duplicate</button>} {sel.kind !== 'door' && <button className={rep?.id === sel.id ? 'active' : undefined} onClick={() => setRep(rep?.id === sel.id ? null : { id: sel.id, count: '4', spacing: sel.kind === 'joist' ? 16 / 12 : 8, custom: '', dir: repeatDir(sel) })}>Repeat</button>} <button onClick={() => { patchMark(sel.id, null); setSelected(null); }}>Delete</button></span></div>
            {isIconMark(sel) && (
              <div className="chips small">Icon size
                <button aria-label="Smaller icon" disabled={(sel.scale ?? 1) <= ICON_SCALE_MIN} onClick={() => patchMark(sel.id, { scale: clampScale((sel.scale ?? 1) - 0.25) })}>−</button>
                <span>{Math.round((sel.scale ?? 1) * 100)}%</span>
                <button aria-label="Bigger icon" disabled={(sel.scale ?? 1) >= ICON_SCALE_MAX} onClick={() => patchMark(sel.id, { scale: clampScale((sel.scale ?? 1) + 0.25) })}>+</button>
                {(sel.scale ?? 1) !== 1 && <button onClick={() => patchMark(sel.id, { scale: undefined })}>Normal</button>}
              </div>
            )}
            {(sel.kind === 'beam' || sel.kind === 'joist') && (
              <div className="chips small">What is the work?
                {WORK_CHOICES[sel.kind].map(o => <button key={o.id} className={sel.work === o.id ? 'opt active' : 'opt'} aria-pressed={sel.work === o.id}
                  onClick={() => patchMark(sel.id, { work: sel.work === o.id ? undefined : o.id })}>{o.label}</button>)}
              </div>
            )}
            {sel.kind === 'beam' && (
              <div className="chips small">Fill joists to the next beam:
                {[{ l: '12 in', ft: 1 }, { l: '16 in', ft: 16 / 12 }, { l: '24 in', ft: 2 }].map(o => <button key={o.l} className="opt" onClick={() => fillJoists(sel.id, o.ft)}>{o.l}</button>)}
              </div>
            )}
            {fillNote && <p className="small muted">{fillNote}</p>}
            {rep?.id === sel.id && (() => {
              const n = parseInt(rep.count, 10), sp = rep.custom.trim() ? parseFloat(rep.custom) / 12 : rep.spacing, ok = n > 0 && sp > 0;
              const inches = Math.round(sp * 12 * 10) / 10, span = ok ? Math.round(n * sp * 12) : 0;
              return (
                <div className="repeat-box">
                  <div className="row">
                    <label>How many more<input inputMode="numeric" style={{ width: 60 }} value={rep.count} onChange={e => setRep({ ...rep, count: e.target.value })} /></label>
                    <label>Or spacing (in)<input inputMode="decimal" style={{ width: 70 }} placeholder={String(inches)} value={rep.custom} onChange={e => setRep({ ...rep, custom: e.target.value })} /></label>
                  </div>
                  <div className="chips"><span className="small">Spacing</span>
                    {REPEAT_SPACINGS.map(o => <button key={o.label} className={!rep.custom.trim() && Math.abs(rep.spacing - o.ft) < 0.01 ? 'opt active' : 'opt'} onClick={() => setRep({ ...rep, spacing: o.ft, custom: '' })}>{o.label}</button>)}
                  </div>
                  <div className="chips"><span className="small">Going</span>
                    {DIRS.map(d => <button key={d.deg} aria-label={`Going ${d.deg === 0 ? 'right' : d.deg === 90 ? 'down' : d.deg === 180 ? 'left' : 'up'}`} className={rep.dir === d.deg ? 'opt active' : 'opt'} onClick={() => setRep({ ...rep, dir: d.deg })}>{d.label}</button>)}
                  </div>
                  <div className="chips">
                    <button className="primary" disabled={!ok} onClick={addRows}>{ok ? `Add ${n} more, ${inches} in apart` : 'Add'}</button>
                    <button onClick={() => setRep(null)}>Cancel</button>
                    {ok && <span className="muted small">Covers {Math.floor(span / 12)}' {span % 12}". Undo takes them all back.</span>}
                  </div>
                </div>
              );
            })()}
            {isLineKind(sel.kind) && <p className="muted small" style={{ margin: '2px 0' }}>Drag the line to move it, or drag its ends to stretch it. Duplicate puts a copy right beside it.</p>}
            {kindInfo(sel.kind).sized && (
              <div className="row">
                {!kindInfo(sel.kind).noCount && <label>How many<input inputMode="numeric" className="joist-count" value={sel.count ?? ''}
                  onChange={e => { const n = parseInt(e.target.value, 10); patchMark(sel.id, { count: n > 0 ? n : null }); }} /></label>}
                {kindInfo(sel.kind).fixed ? <label>{kindInfo(sel.kind).sizeLabel ?? 'Size'}<select value={sel.size ?? ''} onChange={e => patchMark(sel.id, { size: e.target.value })}>
                  <option value="">Pick one</option>{(kindInfo(sel.kind).sizes ?? []).map(z => <option key={z} value={z}>{z}</option>)}</select></label> :
                <label>{kindInfo(sel.kind).sizeLabel ?? 'Size'}<input list={`sizes-${sel.kind}`} className="joist-size" placeholder={kindInfo(sel.kind).sizes?.[0]} value={sel.size ?? ''} onChange={e => patchMark(sel.id, { size: e.target.value })} /></label>}
                <datalist id={`sizes-${sel.kind}`}>{(kindInfo(sel.kind).sizes ?? []).map(z => <option key={z} value={z} />)}</datalist>
              </div>
            )}
            <input placeholder="Note (shows on the proposal and crew map)" value={sel.note ?? ''} onChange={e => patchMark(sel.id, { note: e.target.value })} />
          </div>
        )}
        {counts.length > 0 && (
          <div className="counts-box small"><strong>On this drawing:</strong> {counts.join(' · ')}</div>
        )}
        {marks.some(m => m.n) && (
          <ol className="mark-list">
            {marks.filter(m => m.n).map(m => (
              <li key={m.id}>
                <strong>{m.n}.</strong> <span className="mark-dot" style={{ background: kindInfo(m.kind).color }} /> <strong>{kindInfo(m.kind).label}</strong>
                <input placeholder="Note (e.g. cracked beam, 6 ft)" value={m.note ?? ''} onChange={e => patchMark(m.id, { note: e.target.value })} />
                <button className="x" title="Remove" onClick={() => patchMark(m.id, null)}>×</button>
              </li>
            ))}
          </ol>
        )}
      </>) : mode === 'drag' || mode === 'box' ? <DragDraw hideLengths={!!hide.lengths} hideOthers={!!hide.others} box={mode === 'box'} onBox={addBoxShape} walls={active.walls} origin={active.origin} others={sections.filter(s => s.id !== activeId && s.walls.length).map(s => ({ id: s.id, label: s.nameHidden ? '' : s.label ?? '', pts: placedVertices(s), extra: sectionIsExtra(s) }))}
        onChange={walls => update({ walls })} onBranch={branch} onUndo={undo} canUndo={canUndo} onRedo={redo} canRedo={canRedo} detached={!!active.detached} /> : (<>
      <PlanEditor hide={hide} sections={sections} activeId={activeId} />

      <div className="wall-entry">
        <input inputMode="decimal" placeholder="Length (ft)" value={len}
          onChange={e => setLen(e.target.value)} onKeyDown={e => e.key === 'Enter' && addWall()} />
        {DIRS.map(d => (
          <button key={d.deg} className={dir === d.deg ? 'dir active' : 'dir'} onClick={() => setDir(d.deg)}>{d.label}</button>
        ))}
        <input className="angle" inputMode="numeric" title="Angle (degrees)" value={dir}
          onChange={e => setDir(((Number(e.target.value) || 0) % 360 + 360) % 360)} />
        <button className="primary" onClick={addWall}>Add wall</button>
        <button onClick={undo} disabled={!canUndo}>↶ Undo</button>
      </div>
      </>)}

      {active.walls.length > 2 && !result.isClosed && (
        <p className="warn">The shape is {result.closureGapFt} ft from closing. Check a measurement.</p>
      )}

      <table className="results">
        <thead><tr><th></th><th>Calculated</th><th>Rep override</th><th>Used for pricing</th></tr></thead>
        <tbody>
          <tr>
            <td>Linear ft of wall</td>
            <td>{result.calcPerimeterLf}</td>
            <td><input inputMode="decimal" value={active.overridePerimeterLf ?? ''}
              onChange={e => update({ overridePerimeterLf: numOrNull(e.target.value) })} /></td>
            <td><strong>{result.perimeterLf}</strong></td>
          </tr>
          <tr>
            <td>Interior sq ft</td>
            <td>{result.calcAreaSf}</td>
            <td><input inputMode="decimal" value={active.overrideAreaSf ?? ''}
              onChange={e => update({ overrideAreaSf: numOrNull(e.target.value) })} /></td>
            <td><strong>{result.areaSf}</strong></td>
          </tr>
        </tbody>
      </table>
      {result.overridden && (
        <label className="block">Reason for override
          <input value={active.overrideReason ?? ''} onChange={e => update({ overrideReason: e.target.value })} />
        </label>
      )}
      {needsOverrideReview(result) && (
        <p className="warn">Override is {result.overridePct}% off the drawing. Your manager will see a flag.</p>
      )}

      <div className="totals">
        <div><span>Exterior perimeter</span><strong>{sum.exteriorLf} lf</strong></div>
        <div><span>Crawl / foundation wall</span><strong>{sum.perimeterLf} lf</strong></div>
        <div><span>Interior</span><strong>{sum.interiorSf} sq ft</strong></div>
        <div><span>Attic</span><strong>{sum.atticSf} sq ft</strong></div>
      </div>
      <CompanyCamSend sections={sections} customer={customer} rep={repName} />
    </div>
  );
}
