// Draws a Scene (lib/crawl3d.ts) with three.js. Feet; x right, z = the drawing's y, up is height. Every texture is painted
// here on a canvas, so there is nothing to download. Loaded only when someone opens the 3D view.
import * as T from 'three';
import { framing, partShows, WALL_FT, type Part, type Scene, type XY } from '../lib/crawl3d';
import { isInside, slices } from '../lib/region';

type G2 = CanvasRenderingContext2D;
type Grow = { o: T.Object3D; delay: number; axis: 'x' | 'y' | 'drop' | 'pop' };
export type Model = ReturnType<typeof buildModel>;

const LIFT = 2.3; // subfloor patches float this far above the joists in the overview, so the joists under them show

export function buildModel(s: Scene, aniso: number) {
  const H = s.h, JH = s.jd, all = s.areas.flat();
  const x0 = Math.min(...all.map(p => p[0])), x1 = Math.max(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), y1 = Math.max(...all.map(p => p[1]));
  const W = x1 - x0, D = y1 - y0, OX = -(x0 + x1) / 2, OZ = -(y0 + y1) / 2;
  const polys = s.areas.map(a => a.map(([x, y]) => ({ x, y }))), cut = slices(polys), inRoom = (x: number, y: number) => isInside(polys, { x, y });
  const world = new T.Group(); world.position.set(OX, 0, OZ);
  const both = new T.Group(), inside = new T.Group(), outside = new T.Group(); world.add(both, inside, outside);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, R = (a: number, b: number) => a + rnd() * (b - a);

  // ---------- textures ----------
  const tex = (w: number, h: number, draw: (g: G2, w: number, h: number) => void, repeat = false) => {
    const c = document.createElement('canvas'); c.width = Math.max(4, Math.round(w)); c.height = Math.max(4, Math.round(h)); draw(c.getContext('2d')!, c.width, c.height);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = aniso;
    if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping; return t;
  };
  const speck = (g: G2, w: number, h: number, n: number, cols: string[], a: number, b: number) => { for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; const q = R(a, b); g.fillRect(R(0, w), R(0, h), q, q); } };
  const blob = (g: G2, x: number, y: number, r: number) => { g.beginPath(); for (let i = 0; i <= 14; i++) { const a = (i / 14) * 6.283, q = r * (i % 14 ? R(0.6, 1.15) : 1); g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q * 1.3, y + Math.sin(a) * q); } g.closePath(); };
  const wood = (base: string, dark: string, light: string) => tex(512, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { g.strokeStyle = i % 3 ? dark : light; g.globalAlpha = R(0.08, 0.4); g.lineWidth = R(0.5, 2.4); const y = R(0, h), a = R(-5, 5); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + a, w * 0.6, y - a, w, y + a * 0.4); g.stroke(); }
    for (let i = 0; i < 3; i++) { const x = R(30, w - 30), y = R(20, h - 20); for (let r = 9; r > 1; r -= 2) { g.globalAlpha = 0.35; g.strokeStyle = dark; g.beginPath(); g.ellipse(x, y, r * 2, r, 0, 0, 7); g.stroke(); } }
  }, true);
  const block = tex(512, 256, (g, w, h) => {
    g.fillStyle = '#8f8d87'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 2; r++) for (let c = -1; c < 3; c++) { const v = R(158, 182) | 0; g.fillStyle = `rgb(${v},${v - 2},${v - 9})`; g.fillRect(c * 256 + r * 128 + 4, r * 128 + 4, 248, 120); }
    g.globalAlpha = 0.3; speck(g, w, h, 5000, ['#6f6d66', '#d8d6cf', '#8a8780'], 1, 3);
  }, true);
  const PX = Math.min(24, 1500 / Math.max(W, D)), CW = W * PX, CH = D * PX, k = (CW * CH) / 1.3e6; // one canvas over the whole footprint
  const n = (v: number) => Math.round(v * Math.min(1.4, Math.max(0.25, k)));
  const dirt = () => tex(CW, CH, (g, w, h) => {
    g.fillStyle = '#7b5c40'; g.fillRect(0, 0, w, h); g.globalAlpha = 0.25;
    for (let i = 0; i < n(260); i++) { g.fillStyle = i % 2 ? '#5d4530' : '#9a7a59'; g.beginPath(); g.ellipse(R(0, w), R(0, h), R(8, 60), R(6, 30), R(0, 3), 0, 7); g.fill(); }
    g.globalAlpha = 0.6; speck(g, w, h, n(9000), ['#4b3826', '#a98a67', '#c2a886', '#69503a'], 1, 4);
  });
  const oldPlastic = () => tex(CW, CH, (g, w, h) => { // worn all over: where the gaps are isn't on the drawing, so none are drawn
    g.globalAlpha = 0.8; g.fillStyle = '#9d9686'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n(420); i++) { g.strokeStyle = i % 2 ? '#7a7262' : '#c5bfb0'; g.globalAlpha = R(0.12, 0.5); g.lineWidth = R(1, 5); const x = R(0, w), y = R(0, h); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + R(-90, 90), y + R(-40, 40), x + R(-140, 140), y + R(-70, 70)); g.stroke(); }
    g.globalAlpha = 0.4; speck(g, w, h, n(5200), ['#6b5038', '#8a6a4b', '#5b4430'], 1, 6);
  });
  const newPlastic = () => tex(CW, CH, (g, w, h) => {
    g.fillStyle = '#d5dad8'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n(160); i++) { g.strokeStyle = i % 2 ? '#c3cac7' : '#e6eae8'; g.globalAlpha = R(0.2, 0.6); g.lineWidth = R(1, 6); const x = R(0, w), y = R(0, h); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + R(-60, 60), y + R(-60, 60), x + R(-150, 150), y + R(-50, 50)); g.stroke(); }
    g.globalAlpha = 1; for (let x = 10; x < W - 1; x += 10) { g.fillStyle = '#9fabac'; g.fillRect(x * PX - 0.2 * PX, 0, 0.4 * PX, h); g.fillStyle = '#bcc6c5'; g.fillRect(x * PX - 0.12 * PX, 0, 0.24 * PX, h); }
  });
  const ceiling = () => tex(CW, CH, (g, w, h) => { for (let y = 0; y < h; y += 13) { const v = R(-12, 12); g.fillStyle = `rgb(${168 + v},${128 + v},${84 + v})`; g.fillRect(0, y, w, 12); g.fillStyle = '#4a3420'; g.fillRect(0, y + 12, w, 1); } });
  const stain = (cols: string[]) => tex(256, 256, g => { for (let i = 0; i < 210; i++) { const a = R(0, 6.28), r = Math.pow(rnd(), 0.7) * 112; g.globalAlpha = R(0.2, 0.6); g.fillStyle = cols[i % cols.length]; blob(g, 128 + Math.cos(a) * r, 128 + Math.sin(a) * r, R(2, 11)); g.fill(); } });
  const grass = () => tex(512, 512, (g, w, h) => {
    g.fillStyle = '#5d7a45'; g.fillRect(0, 0, w, h); g.globalAlpha = 0.35; speck(g, w, h, 14000, ['#48643a', '#78965a', '#547040'], 1, 4);
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; const r = g.createRadialGradient(256, 256, 130, 256, 256, 254); r.addColorStop(0, '#000'); r.addColorStop(1, 'transparent'); g.fillStyle = r; g.fillRect(0, 0, w, h);
  });
  const boards = (fill: string, line: string, bad: boolean) => tex(384, 384, (g, w, h) => {
    g.fillStyle = fill; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 48) { g.fillStyle = line; g.fillRect(0, y, w, 2); }
    if (bad) for (let i = 0; i < 220; i++) { const q = R(0, 6.28), r = Math.pow(rnd(), 0.6) * 170; g.globalAlpha = R(0.1, 0.35); g.fillStyle = i % 4 ? '#2b1c10' : '#6b4a2c'; blob(g, 192 + Math.cos(q) * r, 192 + Math.sin(q) * r, R(8, 30)); g.fill(); }
    else for (let i = 0; i < 90; i++) { g.globalAlpha = 0.3; g.strokeStyle = i % 2 ? '#c49d5c' : '#f5e3ba'; g.lineWidth = R(1, 4); const y = R(0, h); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(130, y + R(-20, 20), 260, y + R(-20, 20), w, y); g.stroke(); }
  });

  // ---------- materials + helpers ----------
  const M = (o: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  const mOld = M({ map: wood('#b98a58', '#7a5230', '#d9b283') }), mDark = M({ map: wood('#5f3b26', '#2c1a0c', '#83573a') }), mNew = M({ map: wood('#e6cd86', '#b39550', '#f7e8b4') });
  const mSteel = M({ color: 0xb4bec4, metalness: 0.45, roughness: 0.4, side: T.DoubleSide }), mConc = M({ color: 0xc9c7c0 }), mBlack = M({ color: 0x1b1d1f, roughness: 0.6 }), mWhite = M({ color: 0xe9ece6, roughness: 0.5 });
  const mPier = M({ map: block }), mPierOld = M({ map: block, color: 0x9a8f80 });
  const shade = <O extends T.Mesh>(m: O) => { m.castShadow = m.receiveShadow = true; return m; };
  const box = (g: T.Object3D, a: number, b: number, c: number, d: number, e: number, f: number, mat: T.Material) => { const m = shade(new T.Mesh(new T.BoxGeometry(b - a, f - e, d - c), mat)); m.position.set((a + b) / 2, (e + f) / 2, (c + d) / 2); g.add(m); return m; };
  const cyl = (g: T.Object3D, r: number, h0: number, h1: number, x: number, y: number, mat: T.Material, sides = 20) => { const m = shade(new T.Mesh(new T.CylinderGeometry(r, r, h1 - h0, sides), mat)); m.position.set(x, (h0 + h1) / 2, y); g.add(m); return m; };
  /** A board from a to b on the plan, at any angle. */
  const board = (g: T.Object3D, a: XY, b: XY, w: number, h0: number, h1: number, mat: T.Material, side = 0) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = shade(new T.Mesh(new T.BoxGeometry(L, h1 - h0, w), mat)), uv = m.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * L) / 6);
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    m.position.set((a[0] + b[0]) / 2 - Math.sin(t) * side, (h0 + h1) / 2, (a[1] + b[1]) / 2 + Math.cos(t) * side); m.rotation.y = -t; g.add(m); return m;
  };
  const each = (pts: XY[], fn: (a: XY, b: XY) => void) => pts.slice(1).forEach((b, i) => fn(pts[i], b));
  /** The floor's exact shape at height h; its texture is the whole-footprint canvas. */
  const floor = (g: T.Object3D, h: number, mat: T.Material, down = false) => {
    const pos: number[] = [], uv: number[] = [];
    for (const q of cut) {
      const c: XY[] = [[q.l0, q.y0], [q.r0, q.y0], [q.r1, q.y1], [q.l1, q.y1]];
      for (const i of down ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { pos.push(c[i][0], h, c[i][1]); uv.push((c[i][0] - x0) / W, 1 - (c[i][1] - y0) / D); }
    }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const m = new T.Mesh(geo, mat); m.receiveShadow = true; g.add(m); return m;
  };
  const poly = (g: T.Object3D, pts: XY[], h: number, mat: T.Material) => {
    const sh = new T.Shape(pts.map(p => new T.Vector2(p[0], -p[1]))), m = new T.Mesh(new T.ShapeGeometry(sh), mat); m.rotation.x = -Math.PI / 2; m.position.y = h; m.receiveShadow = true; g.add(m); return m;
  };
  /** Local frame on a wall face: x along the wall, z pointing outside. */
  const wallFrame = (g: T.Object3D, at: XY, nrm: XY) => { const o = new T.Group(); o.position.set(at[0], 0, at[1]); o.rotation.y = Math.atan2(nrm[0], nrm[1]); g.add(o); return o; };

  // ---------- ground and what is around the house ----------
  floor(both, 0, M({ map: dirt() }));
  const lawn = new T.Mesh(new T.PlaneGeometry(1, 1), M({ map: grass(), transparent: true, depthWrite: false }));
  const span = Math.max(W, D, ...s.pads.flatMap(p => p.pts.map(q => 2 * Math.max(Math.abs(q[0] + OX), Math.abs(q[1] + OZ))))) * 1.25 + 34;
  lawn.scale.set(span, span, 1); lawn.rotation.x = -Math.PI / 2; lawn.position.set(-OX, -0.08, -OZ); lawn.receiveShadow = true; lawn.renderOrder = -2; outside.add(lawn);
  const PAD: Record<string, number> = { building: 0xb9bbb6, pool: 0x5fb4d8, deck: 0xb48a56, driveway: 0xa9abaa, shed: 0xc4c1ba };
  s.pads.forEach((p, i) => { poly(outside, p.pts, -0.05 + i * 0.002, M({ color: PAD[p.kind] ?? 0xb9bbb6 })); const pts = [...p.pts, p.pts[0]].map(q => new T.Vector3(q[0], 0.02, q[1])); outside.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }))); });
  s.noGo.forEach(p => poly(both, p, 0.09, M({ color: 0x6b7280, transparent: true, opacity: 0.6 })));

  // ---------- foundation walls, exactly as drawn: the ones between you and the inside fade ----------
  const walls: { mats: T.MeshStandardMaterial[]; parts: T.Mesh[]; n: XY; x: number; y: number; mid: boolean }[] = [];
  s.walls.forEach((w, wi) => {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), mat = M({ map: block, transparent: true }), rim = M({ map: mOld.map, transparent: true }), parts: T.Mesh[] = [];
    const ux = (w.b[0] - w.a[0]) / L, uy = (w.b[1] - w.a[1]) / L, g = new T.Group(); g.position.set(w.a[0], 0, w.a[1]); g.rotation.y = -Math.atan2(uy, ux); both.add(g);
    const eps = (wi % 7) * 0.004, t = WALL_FT / 2 - eps, e = WALL_FT / 2 - eps; // corners overlap; tiny steps keep the faces from flickering
    const piece = (a: number, b: number, h0: number, h1: number, m: T.MeshStandardMaterial) => {
      if (b - a < 0.02 || h1 - h0 < 0.02) return;
      const q = box(g, a, b, -t, t, h0, h1, m), uv = q.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (a + 1 + uv.getX(i) * (b - a)) / 2.667, (h0 + uv.getY(i) * (h1 - h0)) / 1.333);
      parts.push(q);
    };
    const holes = s.openings.filter(o => { const dx = o.at[0] - w.a[0], dy = o.at[1] - w.a[1], v = dx * ux + dy * uy; return Math.abs(dx * uy - dy * ux) < 0.1 && v > -0.05 && v < L + 0.05; })
      .map(o => { const v = Math.min(Math.max((o.at[0] - w.a[0]) * ux + (o.at[1] - w.a[1]) * uy, Math.min(o.w / 2, L / 2)), Math.max(L - o.w / 2, L / 2)); return [v - Math.min(o.w, L) / 2, v + Math.min(o.w, L) / 2]; }).sort((a, b) => a[0] - b[0]);
    const top = Math.min(2.5, H - 0.4); let from = -e;
    for (const [a, b] of holes) { piece(from, a, 0, H - eps, mat); piece(Math.max(a, from), b, top, H - eps, mat); piece(Math.max(a, from), b, 0, 0.35, mat); from = Math.max(from, b); }
    piece(from, L + e, 0, H - eps, mat); if (w.kind === 'out') piece(-e, L + e, H, H + JH - eps, rim);
    walls.push({ mats: [mat, rim], parts, n: w.n, x: (w.a[0] + w.b[0]) / 2, y: (w.a[1] + w.b[1]) / 2, mid: w.kind === 'mid' });
  });

  // ---------- floor framing nobody marked ----------
  const mFrame = M({ map: mOld.map, transparent: true }), fr = framing(s), JW = 0.125, mx = new T.Matrix4(), col = new T.Color();
  const joists = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), mFrame, Math.max(1, fr.joists.length)); joists.frustumCulled = false; joists.count = fr.joists.length;
  fr.joists.forEach((j, i) => { const L = j.to - j.from, c = (j.from + j.to) / 2, ex = s.run === 'x'; mx.makeScale(ex ? L : JW, JH, ex ? JW : L); mx.setPosition(ex ? c : j.at, H + JH / 2, ex ? j.at : c); joists.setMatrixAt(i, mx); const v = R(0.82, 1.05); joists.setColorAt(i, col.setRGB(v, v, v)); });
  joists.receiveShadow = true; both.add(joists);
  for (const b of fr.beams) board(both, b.a, b.b, b.w, H - b.d, H, mOld);
  floor(inside, H + JH, M({ map: ceiling() }), true);

  // ---------- everything that was marked ----------
  const made: { p: Part; o: T.Object3D }[] = [], grow: Grow[] = [];
  const texRot = stain(['#231d18', '#3a3128', '#c9c6b8', '#2c2a22']), texBite = stain(['#3b2616', '#6e4a2a', '#1f140b', '#8a6238']), bad = boards('#a27a4d', '#5a3f25', true), good = boards('#e6ca95', '#8a6a37', false);
  let order = 0;
  for (const p of s.parts) {
    const o = new T.Group(); world.add(o); made.push({ p, o });
    const [x, y] = p.pts[0] ?? [0, 0], neu = p.when === 'plan'; let axis: Grow['axis'] = 'drop', delay = 0.5 + (order % 12) * 0.05; if (neu) order++;
    switch (p.k) {
      case 'joist': {
        const w = p.w ?? JW, d = p.d ?? JH;
        each(p.pts, (a, b) => {
          if (!neu) board(o, a, b, w, H - 0.01, H + d, mDark);
          else if (p.style === 'replace') board(o, a, b, w, H, H + d, mNew);
          else { board(o, a, b, w, H, H + d, mOld); board(o, a, b, w, H, H + d, mNew, w); }
        }); break;
      }
      case 'beam': each(p.pts, (a, b) => board(o, a, b, p.w!, H - p.d!, H, neu ? mNew : mDark)); break;
      case 'post': {
        const top = H - (p.top ?? 0); axis = 'y'; delay = 0.25 + (order % 12) * 0.05;
        box(o, x - 0.65, x + 0.65, y - 0.65, y + 0.65, 0.04, 0.3, mConc); box(o, x - 0.3, x + 0.3, y - 0.3, y + 0.3, 0.3, 0.35, mSteel);
        cyl(o, 0.13, 0.35, top - 0.33, x, y, mSteel); cyl(o, 0.07, top - 0.38, top - 0.05, x, y, mSteel); cyl(o, 0.17, top - 0.4, top - 0.32, x, y, mSteel); box(o, x - 0.3, x + 0.3, y - 0.27, y + 0.27, top - 0.05, top, mSteel); break;
      }
      case 'pier': {
        const top = H - (p.top ?? 0), rows = Math.max(1, Math.floor((top - 0.12) / 0.667)), rh = (top - 0.12) / rows; axis = 'y';
        for (let r = 0; r < rows; r++) { const m = box(o, x - 0.66, x + 0.66, y - 0.66, y + 0.66, r * rh, (r + 1) * rh - 0.02, neu ? mPier : mPierOld); m.rotation.y = (r % 2 ? Math.PI / 2 : 0) + (neu ? 0 : [0.05, -0.07, 0.04][r % 3]); }
        box(o, x - 0.5, x + 0.5, y - 0.4, y + 0.4, top - 0.12, top, neu ? mNew : mDark); break;
      }
      case 'rot': case 'termite': {
        const r = p.w ?? 2, map = p.k === 'rot' ? texRot : texBite, mat = M({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
        for (const j of [...fr.joists.map(q => ({ at: q.at, from: q.from, to: q.to })), ...s.parts.filter(q => q.k === 'joist' && q.when === 'today').map(q => { const a = q.pts[0], b = q.pts[q.pts.length - 1], i = s.run === 'x' ? 0 : 1; return { at: (a[1 - i] + b[1 - i]) / 2, from: Math.min(a[i], b[i]), to: Math.max(a[i], b[i]) }; })]) {
          const c = s.run === 'x' ? y : x, l = s.run === 'x' ? x : y, off = Math.abs(j.at - c); if (off >= r) continue;
          const half = Math.sqrt(r * r - off * off), a = Math.max(j.from, l - half), b = Math.min(j.to, l + half); if (b - a < 0.15) continue;
          const m = s.run === 'x' ? box(o, a, b, j.at - JW / 2 - 0.015, j.at + JW / 2 + 0.015, H - 0.012, H + JH + 0.012, mat) : box(o, j.at - JW / 2 - 0.015, j.at + JW / 2 + 0.015, a, b, H - 0.012, H + JH + 0.012, mat);
          m.castShadow = false; m.renderOrder = 3;
        }
        const c = new T.Mesh(new T.PlaneGeometry(r * 2, r * 2), M({ map, transparent: true, depthWrite: false })); c.rotation.x = Math.PI / 2; c.position.set(x, H + JH - 0.012, y); c.userData.only = 'in'; o.add(c); break;
      }
      case 'tube': { const f = wallFrame(o, [x, y], p.n!), m = M({ color: 0x7a5b3e, roughness: 1 }); for (const q of [-1, 1]) for (let i = 0; i < 6; i++) box(f, -0.07 + Math.sin(i * 1.7) * 0.06, 0.05 + Math.sin(i * 1.7) * 0.06, q * WALL_FT / 2 - 0.05, q * WALL_FT / 2 + 0.05, (i * H) / 6, ((i + 1) * H) / 6 + 0.02, m); break; }
      case 'water': {
        const sh = new T.Shape(), r = p.w ?? 2.4; for (let i = 0; i <= 40; i++) { const a = (i / 40) * 6.2832, q = r * (1 + 0.16 * Math.sin(a * 3 + x) + 0.09 * Math.sin(a * 5 + y)); sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); }
        const m = new T.Mesh(new T.ShapeGeometry(sh), M({ color: 0x3f7f9c, roughness: 0.08, metalness: 0.25, transparent: true, opacity: 0.82 })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.07, y); m.renderOrder = 2; o.add(m); break;
      }
      case 'drain': { const gr = M({ color: 0x9aa0a0, roughness: 1 }), pipe = M({ color: 0x23282b, roughness: 0.5 }); axis = 'pop'; delay = 0.2; each(p.pts, (a, b) => { board(o, a, b, 0.95, 0.01, 0.1, gr); board(o, a, b, 0.3, 0.05, 0.26, pipe); }); break; }
      case 'sump': cyl(o, 0.8, 0.02, 0.22, x, y, mBlack, 28); cyl(o, 0.68, 0.2, 0.26, x, y, M({ color: 0x4b5358 }), 28); cyl(o, 0.09, 0.2, H - 0.2, x + 0.3, y, mWhite); break;
      case 'dehu': {
        const g = new T.Group(); g.position.set(x, 0, y); g.rotation.y = -0.5; o.add(g); const b0 = neu ? 0.42 : 0.4, hh = Math.min(1.15, H - 0.9); delay = 0.9;
        for (const [i, q] of [[-0.75, -0.35], [0.75, -0.35], [-0.75, 0.35], [0.75, 0.35]]) box(g, i - 0.16, i + 0.16, q - 0.16, q + 0.16, 0.04, b0, neu ? mBlack : mConc);
        box(g, -1.05, 1.05, -0.5, 0.5, b0, b0 + hh, M({ color: neu ? 0xd3d8d9 : 0x9c9b94, roughness: 0.45 })); box(g, 1.05, 1.08, -0.42, 0.42, b0 + 0.1, b0 + hh - 0.1, M({ color: neu ? 0x5f6b70 : 0x6d5f4d }));
        if (neu) { box(g, -0.5, 0.5, 0.5, 0.52, b0 + 0.3, b0 + 0.8, M({ color: 0x59707c })); const d = shade(new T.Mesh(new T.CylinderGeometry(0.4, 0.4, 0.5, 28, 1, true), mSteel)); d.rotation.z = Math.PI / 2; d.position.set(-1.28, b0 + hh / 2, 0); g.add(d); } break;
      }
      case 'subfloor': {
        const a = x - p.w! / 2, b = x + p.w! / 2, c = y - p.d! / 2, d = y + p.d! / 2, mat = M({ map: neu ? good : bad }), top = H + JH; delay = 1;
        const up = box(o, a, b, c, d, top + LIFT, top + LIFT + 0.1, mat); up.userData.only = 'out';
        const pts: T.Vector3[] = []; for (const u of [a, b]) for (const v of [c, d]) pts.push(new T.Vector3(u, top, v), new T.Vector3(u, top + LIFT, v));
        const l = new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), new T.LineDashedMaterial({ color: 0xffffff, dashSize: 0.22, gapSize: 0.16, transparent: true, opacity: 0.75 })); l.computeLineDistances(); l.userData.only = 'out'; o.add(l);
        const under = new T.Mesh(new T.PlaneGeometry(p.w!, p.d!), mat); under.rotation.x = Math.PI / 2; under.position.set(x, top - 0.012, y); under.userData.only = 'in'; o.add(under); break;
      }
      case 'sill': board(o, p.pts[0], p.pts[1], WALL_FT + 0.06, H - 0.12, H + 0.02, neu ? mNew : mDark); break;
      case 'band': board(o, p.pts[0], p.pts[1], WALL_FT + 0.06, H + 0.02, H + JH + 0.02, neu ? mNew : mDark); break;
      case 'vent': {
        const f = wallFrame(o, [x, y], p.n!), z = WALL_FT / 2, t0 = Math.max(0.4, H - 1), t1 = t0 + 0.67; axis = 'pop'; delay = 0.7;
        for (const q of [-1, 1]) {
          const a = Math.min(q * z, q * (z + 0.05)), b = Math.max(q * z, q * (z + 0.05));
          if (p.style === 'cover') box(f, -0.75, 0.75, a, b, t0 - 0.06, t1 + 0.06, mWhite);
          else { box(f, -0.67, 0.67, a, b, t0, t1, p.style === 'screen' ? mSteel : mBlack); for (let i = 0; i < 4; i++) box(f, -0.62, 0.62, a - 0.01, b + 0.01, t0 + 0.08 + i * 0.15, t0 + 0.12 + i * 0.15, mSteel); if (p.style === 'screen') for (let i = -5; i <= 5; i++) box(f, i * 0.115 - 0.01, i * 0.115 + 0.01, a - 0.02, b + 0.02, t0 + 0.02, t1 - 0.02, mBlack); }
        } break;
      }
      case 'door': {
        const f = wallFrame(o, [x, y], p.n!), t0 = 0.35, t1 = Math.min(2.5, H - 0.4), z = WALL_FT / 2; axis = 'pop'; delay = 0.75;
        if (p.style === 'wall') { box(f, -1.3, 1.3, -z + 0.03, z - 0.03, t0, t1, mPier); break; } // cut in as part of the work: solid wall today
        box(f, -1.3, 1.3, z - 0.2, z - 0.08, t0, t1, neu ? mWhite : mDark);
        if (neu) { box(f, -0.12, 0.12, z - 0.08, z, (t0 + t1) / 2 - 0.07, (t0 + t1) / 2 + 0.07, mBlack); for (const [a, b, c, d] of [[-1.3, 1.3, t1 - 0.1, t1], [-1.3, 1.3, t0, t0 + 0.1], [-1.3, -1.2, t0, t1], [1.2, 1.3, t0, t1]]) box(f, a, b, z - 0.08, z + 0.03, c, d, mWhite); } break;
      }
      case 'hole': { const f = wallFrame(o, [x, y], p.n!), z = WALL_FT / 2; axis = 'pop'; for (const q of [-1, 1]) { const m = shade(new T.Mesh(new T.CylinderGeometry(neu ? 0.34 : 0.27, neu ? 0.34 : 0.27, 0.05, 18), neu ? mSteel : mBlack)); m.rotation.x = Math.PI / 2; m.position.set(0, Math.min(1.1, H * 0.35), q * z); f.add(m); } break; }
      case 'station': cyl(o, 0.4, -0.02, 0.08, x, y, M({ color: 0x3f7a35 }), 24); cyl(o, 0.12, 0.08, 0.11, x, y, mBlack, 16); break;
      case 'barrier': floor(o, neu ? 0.05 : 0.035, neu ? M({ map: newPlastic(), roughness: 0.4 }) : M({ map: oldPlastic(), roughness: 0.55 })); axis = 'x'; delay = 0; break;
      case 'foam': { // encapsulation: liner (or foam board) up the inside of the outside walls
        axis = 'y'; delay = 0.3; const m = M({ color: p.style === 'foam' ? 0xd7dde2 : 0xdfe4e2, roughness: 0.45, side: T.DoubleSide, transparent: true }), z = WALL_FT / 2 + 0.03;
        for (const w of s.walls) if (w.kind === 'out') board(o, [w.a[0] - w.n[0] * z, w.a[1] - w.n[1] * z], [w.b[0] - w.n[0] * z, w.b[1] - w.n[1] * z], p.style === 'foam' ? 0.16 : 0.03, 0.05, H - 0.3, m); break;
      }
      case 'insulation': {
        const sp: [number, number, number][] = []; for (const j of fr.joists) for (let q = j.from + 1; q < j.to - 1; q += 4) { const c = j.at - 0.667; if (inRoom(s.run === 'x' ? q + 1 : c, s.run === 'x' ? c : q + 1)) sp.push([c, q, Math.min(4, j.to - q)]); }
        const g = new T.BoxGeometry(1, 1, 1, 6, 1, 1), im = new T.InstancedMesh(g, M({ color: neu ? 0xf0b9b4 : 0xb58570, roughness: 1 }), Math.max(1, sp.length)), e = new T.Euler(), qn = new T.Quaternion(); im.count = sp.length; im.frustumCulled = false;
        sp.forEach(([c, q, L], i) => { const droop = neu ? 0 : R(0, 0.12); e.set(0, 0, 0); if (!neu) e[s.run === 'x' ? 'z' : 'x'] = R(-0.05, 0.05); const pos = new T.Vector3(s.run === 'x' ? q + L / 2 : c, H + JH * 0.55 - droop, s.run === 'x' ? c : q + L / 2); mx.compose(pos, qn.setFromEuler(e), new T.Vector3(s.run === 'x' ? L : 1.18, JH * 0.7, s.run === 'x' ? 1.18 : L)); im.setMatrixAt(i, mx); const v = neu ? R(0.95, 1.05) : R(0.7, 1.05); im.setColorAt(i, col.setRGB(v, v, v)); });
        im.userData.only = 'in'; o.add(im); axis = 'pop'; break;
      }
      case 'clean': break;
    }
    if (neu && o.children.length) grow.push({ o, delay, axis });
    if (p.k === 'barrier') { o.position.x = x0; o.children.forEach(c => { c.position.x = -x0; }); } // rolls out from the left wall
  }

  /** Shows what belongs to this view: today or the plan, minus packages left out, from outside or inside. */
  const show = (when: 'today' | 'plan', ins: boolean, off: string[]) => {
    for (const { p, o } of made) o.visible = partShows(p, when, off);
    inside.visible = ins; outside.visible = !ins;
    for (const { o } of made) o.traverse(c => { if (c.userData.only) c.visible = c.userData.only === (ins ? 'in' : 'out'); });
  };
  const at = (x: number, y: number, h: number) => new T.Vector3(x + OX, h, y + OZ);
  const dispose = () => world.traverse(o => { const m = o as T.Mesh; m.geometry?.dispose(); for (const q of ([] as T.Material[]).concat(m.material ?? [])) { (q as T.MeshStandardMaterial).map?.dispose(); q.dispose(); } });
  return { world, walls, joists, mFrame, grow, H, JH, W, D, lift: LIFT, inRoom, show, at, dispose, foam: made.filter(m => m.p.k === 'foam').map(m => m.o) };
}
