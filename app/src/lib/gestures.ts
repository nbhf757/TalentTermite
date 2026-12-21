// Touch gestures shared by the drawing editors (Nathan 2026-12-21, from the iPad drawing-tool research).

/** Touch and hold this long (ms) for a wall's or mark's menu. */
export const HOLD_MS = 500;

/** A fast pinch in (under 0.35 s, fingers ending under 60% apart) means "show me the whole drawing" (Procreate). */
export const isQuickPinch = (t0: number, ratio: number, now = Date.now()) => now - t0 < 350 && ratio < 0.6;
