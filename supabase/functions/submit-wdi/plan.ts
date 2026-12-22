// The drawing for WDI PDFs (Nathan 2026-12-15: the graph goes on the pre-listing report and with buyer-side WDIs).
// Same drawing code as submit-proposal/index.ts (drawPlan, legendLines); keep them in step.
import { concatTransformationMatrix, popGraphicsState, pushGraphicsState, rgb, type PDFFont, type PDFPage } from 'npm:pdf-lib@1.17.1';
import { BOX_FILL, cleanPlan, fitter, gridStep, crowdedLines, lineMid, placeLabels, rgbOf, textLines, type CrewMap } from './crewmap.ts';
const clean = (s: string) => String(s ?? '')
  .replace(/[\u2212\u2010\u2011]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
  .replace(/\u2026/g, '...').replace(/\u2265/g, '>=').replace(/\u2264/g, '<=')
  .replace(/[^\x20-\x7E\u00a0-\u00ff\u2013\u2014\u2022\u20ac\u2122]/g, '');
export { cleanPlan, type CrewMap };

/** Draws the outlines (with wall lengths when asked) and the numbered marks into a box on the page. */
export function drawPlan(page: PDFPage, map: CrewMap, box: { x: number; y: number; w: number; h: number }, reg: PDFFont, bold: PDFFont, lengths: boolean) {
  const muted = rgb(0.45, 0.45, 0.45), f = fitter(map, box);
  // Light grid behind the drawing and a scale bar, bottom-left (Nathan 2026-12-04).
  {
    const tl = f.toFt({ x: box.x, y: box.y + box.h }), br = f.toFt({ x: box.x + box.w, y: box.y });
    const step = gridStep(Math.max(br.x - tl.x, br.y - tl.y)), gc = rgb(0.91, 0.92, 0.94);
    for (let gx = Math.ceil(tl.x / step) * step; gx <= br.x; gx += step) { const x = f.at({ x: gx, y: 0 }).x; page.drawLine({ start: { x, y: box.y }, end: { x, y: box.y + box.h }, thickness: 0.4, color: gc }); }
    for (let gy = Math.ceil(tl.y / step) * step; gy <= br.y; gy += step) { const y = f.at({ x: 0, y: gy }).y; page.drawLine({ start: { x: box.x, y }, end: { x: box.x + box.w, y }, thickness: 0.4, color: gc }); }
    const bar = step * (step <= 2 ? 5 : 2), len = bar * f.scale, x0 = box.x + 8, y0 = box.y + 10, sc = rgb(0.42, 0.45, 0.5);
    page.drawLine({ start: { x: x0, y: y0 }, end: { x: x0 + len, y: y0 }, thickness: 1, color: sc });
    page.drawLine({ start: { x: x0, y: y0 - 3 }, end: { x: x0, y: y0 + 3 }, thickness: 1, color: sc });
    page.drawLine({ start: { x: x0 + len, y: y0 - 3 }, end: { x: x0 + len, y: y0 + 3 }, thickness: 1, color: sc });
    page.drawText(`${bar} ft  (grid ${step} ft)`, { x: x0 + len + 4, y: y0 - 2.5, size: 7, font: reg, color: sc });
  }
  // Exterior dimensions on every wall, just outside the shape (Nathan 2026-12-04), kept off each other and off the
  // building names (Nathan 2026-12-21). Placed in feet with sizes in feet (points / scale), then drawn in points.
  const ptFt = 1 / f.scale, lenSize = 7.5;
  const nameBoxes = map.sections.filter(s => s.label && s.pts.length > 2).map(s => {
    const cx = s.pts.reduce((t, p) => t + p.x, 0) / s.pts.length, cy = s.pts.reduce((t, p) => t + p.y, 0) / s.pts.length;
    const w = reg.widthOfTextAtSize(clean(s.label!).slice(0, 30), 8) * ptFt, h = 8 * ptFt;
    return { x: cx - w / 2, y: cy - h, w, h: h * 1.4 };
  });
  const dims = lengths ? placeLabels(map.sections.map(s => ({ pts: s.pts, size: lenSize })),
    t => ({ w: reg.widthOfTextAtSize(clean(t), lenSize) * ptFt, h: lenSize * ptFt }), 3 / lenSize, nameBoxes) : [];
  for (const [si, s] of map.sections.entries()) {
    const pts = s.pts.map(f.at), col = s.extra ? rgb(0.75, 0.54, 0.24) : rgb(0.17, 0.18, 0.2);
    for (let i = 0; i + 1 < pts.length; i++) page.drawLine({ start: pts[i], end: pts[i + 1], thickness: s.extra ? 1 : 1.8, color: col });
    for (const l of dims[si] ?? []) {
      const t = clean(l.text), c = f.at(l), w = reg.widthOfTextAtSize(t, lenSize);
      if (l.leader) page.drawLine({ start: f.at({ x: l.leader.x1, y: l.leader.y1 }), end: f.at({ x: l.leader.x2, y: l.leader.y2 }), thickness: 0.4, color: muted });
      page.drawText(t, { x: c.x - w / 2, y: c.y - lenSize * 0.35, size: lenSize, font: reg, color: s.extra ? muted : rgb(0.17, 0.18, 0.2) });
    }
    if (s.label && pts.length > 2) {
      const cx = pts.reduce((t, p) => t + p.x, 0) / pts.length, cy = pts.reduce((t, p) => t + p.y, 0) / pts.length;
      const l = clean(s.label).slice(0, 30);
      page.drawText(l, { x: cx - reg.widthOfTextAtSize(l, 8) / 2, y: cy, size: 8, font: reg, color: muted });
    }
  }
  // Boxes under everything else: hatched Inaccessible areas, filled outside details (pool, deck...) with their name
  for (const m of map.marks.filter(k => k.shape === 'area' && k.pts.length >= 2)) {
    const a = f.at(m.pts[0]), b = f.at(m.pts[1]), x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    const out = BOX_FILL[m.kind];
    if (out) {
      const fc = rgbOf(out.fill), sc = rgbOf(m.color);
      page.drawRectangle({ x, y, width: w, height: h, color: rgb(fc.r, fc.g, fc.b), borderColor: rgb(sc.r, sc.g, sc.b), borderWidth: 0.8 });
      const t = clean(out.label.replace(/ \/.*$/, '')), sz = Math.min(8, Math.max(5, h * 0.4));
      if (w > reg.widthOfTextAtSize(t, sz) + 2) page.drawText(t, { x: x + w / 2 - reg.widthOfTextAtSize(t, sz) / 2, y: y + h / 2 - sz * 0.35, size: sz, font: reg, color: rgb(0.2, 0.2, 0.2) });
      continue;
    }
    page.drawRectangle({ x, y, width: w, height: h, color: rgb(0.95, 0.95, 0.95), borderColor: rgb(0.42, 0.45, 0.5), borderWidth: 0.8, borderDashArray: [3, 2] });
    for (let d = -h; d < w; d += 6) {
      const x1 = x + Math.max(d, 0), y1 = y + Math.max(-d, 0), len = Math.min(w - Math.max(d, 0), h - Math.max(-d, 0));
      if (len > 0) page.drawLine({ start: { x: x1, y: y1 }, end: { x: x1 + len, y: y1 + len }, thickness: 0.4, color: rgb(0.6, 0.62, 0.66) });
    }
    if (w > 60 && h > 12) { const t = 'Inaccessible'; page.drawText(t, { x: x + w / 2 - reg.widthOfTextAtSize(t, 7.5) / 2, y: y + h / 2 - 2.6, size: 7.5, font: reg, color: rgb(0.25, 0.25, 0.28) }); }
  }
  const pinsAndLines = map.marks.filter(k => k.shape !== 'area' && k.shape !== 'text'), crowd = crowdedLines(pinsAndLines.map(k => ({ kind: k.kind, pts: k.shape === 'line' ? k.pts : [] })));
  for (const [mi, m] of pinsAndLines.entries()) {
    const c = rgbOf(m.color), col = rgb(c.r, c.g, c.b), pts = m.pts.map(f.at), p = pts[0], solid = m.kind === 'beam' || m.kind === 'joist';
    const white = rgb(1, 1, 1), num = () => { if (m.n) page.drawText(String(m.n), { x: p.x + 7, y: p.y + 5, size: 8.5, font: bold, color: col }); };
    const inCircle = (q: { x: number; y: number }, t: string, size: number, rr: number) => {
      page.drawCircle({ x: q.x, y: q.y, size: rr, color: col, borderColor: white, borderWidth: 1 });
      if (t) page.drawText(t, { x: q.x - bold.widthOfTextAtSize(t, size) / 2, y: q.y - size * 0.35, size, font: bold, color: white });
    };
    for (let i = 0; i + 1 < pts.length; i++) page.drawLine({ start: pts[i], end: pts[i + 1], thickness: m.kind === 'beam' ? 4 : m.kind === 'joist' ? 2.2 : m.kind === 'damaged_lumber' ? 3.5 : 2.5, color: col, ...(solid ? {} : { dashArray: [6, 3] }) });
    // Icon size the rep picked (Nathan 2026-12-22: icons can be made bigger or smaller); lines keep their width.
    const sc = m.shape !== 'line' && m.scale && m.scale !== 1 ? m.scale : 0;
    if (sc) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sc, 0, 0, sc, p.x * (1 - sc), p.y * (1 - sc)));
    try {
      if (m.shape === 'line') {
        // Joists: J in a circle at the middle of the line (Nathan 2026-12-11); older single-point joists: the J circle on the point.
        // Side-by-side rows (Repeat): one letter per bunch, no start dots (Nathan 2026-12-21).
        const cr = crowd[mi] ?? { crowded: false, letter: true };
        if (m.letter) { if (cr.letter) inCircle(pts.length > 1 ? f.at(lineMid(m.pts)) : p, clean(m.letter), 7.5, 7); }
        else if (!cr.crowded) page.drawCircle({ x: p.x, y: p.y, size: 3, color: col });
        num(); // numbered lines (damaged lumber, Tyler 2026-12-14) show their number by the start
        continue;
      }
      if (m.shape === 'square') {
        page.drawRectangle({ x: p.x - 5, y: p.y - 5, width: 10, height: 10, color: rgb(1, 1, 1), borderColor: col, borderWidth: 1 });
        page.drawRectangle({ x: p.x - 2.8, y: p.y - 2.8, width: 5.6, height: 5.6, color: col });
        continue;
      }
      if (m.shape === 'x') {
        page.drawLine({ start: { x: p.x - 5, y: p.y - 5 }, end: { x: p.x + 5, y: p.y + 5 }, thickness: 2.6, color: col });
        page.drawLine({ start: { x: p.x - 5, y: p.y + 5 }, end: { x: p.x + 5, y: p.y - 5 }, thickness: 2.6, color: col });
        num(); continue;
      }
      // Crawl space door: big bold "Z" (Nathan 2026-12-11); Other access: the same Z at icon size. T termite and S Sentricon: bold letters.
      if (m.shape === 'z' || m.shape === 'glyph') {
        const t = m.shape === 'z' ? 'Z' : clean(m.letter ?? '') || '?', zs = m.shape === 'z' && m.kind === 'door' ? 22 : 15, zw = bold.widthOfTextAtSize(t, zs);
        page.drawRectangle({ x: p.x - zw / 2 - 1, y: p.y - zs * 0.42, width: zw + 2, height: zs * 0.84, color: white, opacity: 0.85 });
        page.drawText(t, { x: p.x - zw / 2, y: p.y - zs * 0.36, size: zs, font: bold, color: col });
        num(); continue;
      }
      if (m.shape === 'burst') { // TD in a red jagged circle
        const path = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, rr = i % 2 ? 9 : 11.5; return `${i ? 'L' : 'M'}${(rr * Math.cos(a)).toFixed(2)} ${(rr * Math.sin(a)).toFixed(2)}`; }).join(' ') + ' Z';
        page.drawSvgPath(path, { x: p.x, y: p.y, color: col, borderColor: white, borderWidth: 0.8 });
        const t = clean(m.letter ?? 'TD'); page.drawText(t, { x: p.x - bold.widthOfTextAtSize(t, 7.5) / 2, y: p.y - 2.6, size: 7.5, font: bold, color: white });
        if (m.n) page.drawText(String(m.n), { x: p.x + 11, y: p.y + 7, size: 8.5, font: bold, color: col });
        continue;
      }
      if (m.shape === 'vent') { // vent cover (Nathan 2026-12-14): a louvered grille
        page.drawRectangle({ x: p.x - 8, y: p.y - 5.5, width: 16, height: 11, color: white, borderColor: col, borderWidth: 1.4 });
        for (const dy of [-3, 0, 3]) page.drawLine({ start: { x: p.x - 5.5, y: p.y + dy }, end: { x: p.x + 5.5, y: p.y + dy }, thickness: 1.2, color: col });
        continue;
      }
      if (m.shape === 'hammer') { // repair
        page.drawCircle({ x: p.x, y: p.y, size: 9, color: white, borderColor: col, borderWidth: 1 });
        page.drawLine({ start: { x: p.x - 4, y: p.y - 5 }, end: { x: p.x + 2, y: p.y + 3 }, thickness: 2.2, color: col });
        page.drawLine({ start: { x: p.x - 1.5, y: p.y + 6.5 }, end: { x: p.x + 6.5, y: p.y + 0.5 }, thickness: 4, color: col });
        if (m.n) page.drawText(String(m.n), { x: p.x + 10, y: p.y + 6, size: 8.5, font: bold, color: col });
        continue;
      }
      if (m.shape === 'tree') {
        page.drawCircle({ x: p.x, y: p.y, size: 11, color: rgb(0.85, 0.98, 0.62), opacity: 0.6, borderColor: col, borderWidth: 0.8, borderDashArray: [2, 1.5] });
        page.drawCircle({ x: p.x, y: p.y, size: 2, color: col });
        continue;
      }
      // Circle with its letter (W standing water, D dehu...) or number; a numbered one with a letter has the number beside it.
      const t = clean(m.letter ?? '') || (m.n ? String(m.n) : '');
      inCircle(p, t, 8.5, 8);
      if (m.letter) num();
    } finally { if (sc) page.pushOperators(popGraphicsState()); }
  }
  // Text the rep typed on the drawing (Nathan 2026-12-04), on top, at its size, with a white backing so walls don't cut through it.
  for (const m of map.marks.filter(k => k.shape === 'text')) {
    const size = Math.min(Math.max((m.size ?? 1.5) * f.scale, 5), 40), p = f.at(m.pts[0]);
    textLines(m.note).forEach((line, i) => {
      const t = clean(line); if (!t) return;
      const y = p.y - i * size * 1.2, w = bold.widthOfTextAtSize(t, size);
      page.drawRectangle({ x: p.x - 1, y: y - size * 0.22, width: w + 2, height: size * 1.0, color: rgb(1, 1, 1), opacity: 0.85 });
      page.drawText(t, { x: p.x, y, size, font: bold, color: rgb(0.07, 0.09, 0.15) });
    });
  }
}


/** Legend lines: numbered findings/notes, then the product counts. The rep's notes show on the customer's copy too
 *  (Nathan 2026-12-04); the crew copy also names the section. Typed text is on the drawing itself, not the legend. */
export function legendLines(map: CrewMap, crew: boolean) {
  const lines: { text: string; color: string; bold?: boolean }[] = [];
  for (const m of map.marks) if (m.n) lines.push({ text: `${m.n}. ${m.label}${crew && m.section ? ` (${m.section})` : ''}${m.note ? ` - ${m.note}` : ''}`, color: m.color });
  for (const m of map.marks) if (!m.n && m.note && m.shape !== 'text') lines.push({ text: `${m.label}: ${m.note}`, color: m.color });
  if (map.counts?.length) lines.push({ text: `On this drawing: ${map.counts.join(', ')}`, color: '', bold: true });
  return lines;
}
