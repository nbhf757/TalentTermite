// Magnifier above the finger while dragging (Nathan 2026-12-21, from the research: the finger covers the blue dot and
// the wall's end; ARES Touch's loupe and the "Shift" study). It shows the same drawing, closer, through <use>, with a
// cross where the point lands. Touch and pencil only; a mouse doesn't cover anything.
import type { Point } from '../lib/footprint';

export const LENS_PX = 120;

/** Where the lens sits in the drawing's box (px): above the finger, or below it near the top edge, kept inside. */
export function lensSpot(finger: { x: number; y: number }, box: { w: number; h: number }, size = LENS_PX) {
  const gap = 40, above = finger.y - gap - size;
  const y = above >= 0 ? above : Math.min(finger.y + gap, box.h - size);
  const x = Math.max(0, Math.min(box.w - size, finger.x - size / 2));
  return { x, y };
}

export default function Lens({ target, at, finger, box, spanFt }: {
  /** id of the <g> holding the drawing */ target: string; at: Point; finger: { x: number; y: number };
  box: { w: number; h: number }; /** feet shown across the lens */ spanFt: number;
}) {
  const spot = lensSpot(finger, box), h = spanFt / 2;
  return (
    <div className="lens" style={{ left: spot.x, top: spot.y, width: LENS_PX, height: LENS_PX }} aria-hidden="true">
      <svg viewBox={`${at.x - h} ${at.y - h} ${spanFt} ${spanFt}`} width={LENS_PX} height={LENS_PX}>
        <use href={`#${target}`} />
        <line x1={at.x - h * 0.25} y1={at.y} x2={at.x + h * 0.25} y2={at.y} stroke="#ef4444" strokeWidth={spanFt / 120} />
        <line x1={at.x} y1={at.y - h * 0.25} x2={at.x} y2={at.y + h * 0.25} stroke="#ef4444" strokeWidth={spanFt / 120} />
      </svg>
    </div>
  );
}
