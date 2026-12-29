// The full-screen 3D view: Today / The plan, three ways to look (overview, from above, inside), numbered spots, the
// drawing's measurements, and the rep's photos at the spot they belong to. Draws only when something changes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { itemsFor, leftOver, photosFor, type Item, type Scene } from '../lib/crawl3d';
import { buildModel } from './crawl3dModel';
import type { SpotPhoto } from './Crawl3D';

type When = 'today' | 'plan';
type Look = 'over' | 'top' | 'in';
type Engine = ReturnType<typeof start>;

/** Everything that touches three.js, outside React. */
function start(stage: HTMLElement, pins: HTMLElement, scene: Scene, onTouch: () => void) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ren = new T.WebGLRenderer({ antialias: true, alpha: true });
  ren.setPixelRatio(Math.min(devicePixelRatio, 2)); ren.shadowMap.enabled = true; ren.shadowMap.type = T.PCFShadowMap; ren.shadowMap.autoUpdate = false;
  ren.domElement.setAttribute('role', 'img'); ren.domElement.setAttribute('aria-label', '3D model of the crawl space');
  const sc = new T.Scene(); sc.fog = new T.Fog(0x15110d, 800, 900);
  const cam = new T.PerspectiveCamera(36, 1, 0.05, 900); sc.add(cam);
  const sky = new T.HemisphereLight(0xffffff, 0x9a8f80, 2); sc.add(sky);
  const m = buildModel(scene, Math.min(8, ren.capabilities.getMaxAnisotropy())); sc.add(m.world);
  const R = Math.hypot(m.W, m.D) / 2 + 6, sun = new T.DirectionalLight(0xfff3df, 2.3);
  sun.position.set(-R * 0.75, R * 1.6, R * 0.7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: R * 4 }); sc.add(sun);
  const lamp = new T.SpotLight(0xffe9c8, 0, 60, 0.95, 0.75, 1); lamp.position.set(0.3, 0.25, 0); lamp.target.position.set(0, 0, -5); cam.add(lamp, lamp.target);
  stage.prepend(ren.domElement);
  const ctl = new OrbitControls(cam, ren.domElement); ctl.screenSpacePanning = false;

  let look: Look = 'over', when: When = 'today', off: string[] = [], sel: Item | null = null, dirty = true, build: number | null = null, raf = 0, alive = true;
  let fly: { p0: T.Vector3; t0: T.Vector3; p1: T.Vector3; t1: T.Vector3; s: number } | null = null;
  const v = new T.Vector3(), c = { x: -m.world.position.x, y: -m.world.position.z };
  ctl.addEventListener('change', () => { dirty = true; }); ctl.addEventListener('start', () => { fly = null; onTouch(); });

  const goTo = (pos: T.Vector3, tgt: T.Vector3, jump = false) => {
    if (jump || still) { cam.position.copy(pos); ctl.target.copy(tgt); ctl.update(); fly = null; } else fly = { p0: cam.position.clone(), t0: ctl.target.clone(), p1: pos, t1: tgt, s: performance.now() };
    dirty = true;
  };
  /** Camera spot from which a w x d stretch of the floor fills the view. */
  const fit = (dir: T.Vector3, tgt: T.Vector3, w: number, d: number): [T.Vector3, T.Vector3] => {
    const t = Math.tan((cam.fov * Math.PI) / 360), far = Math.max(w / 2 / (t * cam.aspect), d / 2 / t); return [tgt.clone().add(dir.clone().normalize().multiplyScalar(far)), tgt];
  };
  const over = () => fit(new T.Vector3(-0.42, 1, 1.02), m.at(c.x, c.y, 0), (m.W * 0.92 + m.D * 0.42) * 1.14 + 5, (m.D * 0.72 + m.W * 0.3) * 1.12 + m.H + 12);
  const top = () => fit(new T.Vector3(0, 1, 0.001), m.at(c.x, c.y, 0), m.W + 13, m.D + 20);
  const stand = (from: [number, number, number], to: [number, number, number]): [T.Vector3, T.Vector3] => { const p = m.at(...from), d = m.at(...to).sub(p).normalize().multiplyScalar(0.1); return [p, p.clone().add(d)]; };
  /** No wall between two spots. */
  const clear = (ax: number, ay: number, bx: number, by: number) => !scene.walls.some(({ a: [px, py], b: [qx, qy] }) => {
    const rx = bx - ax, ry = by - ay, sx = qx - px, sy = qy - py, k = rx * sy - ry * sx; if (Math.abs(k) < 1e-9) return false;
    const t = ((px - ax) * sy - (py - ay) * sx) / k, u = ((px - ax) * ry - (py - ay) * rx) / k; return t > 0 && t < 0.96 && u > 0 && u < 1;
  });
  /** A place to stand inside with a clear look at the spot: a few feet back, away from the walls. */
  const standBy = (to: [number, number, number]): [T.Vector3, T.Vector3] => {
    const eye = Math.min(1.9, m.H * 0.55); let best: [number, number] | null = null, score = -1;
    for (const r of [7, 5.5, 4, 2.8]) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, x = to[0] + Math.cos(a) * r, y = to[1] + Math.sin(a) * r; let ok = true, room = 0;
      for (let q = 0.25; q <= 1; q += 0.125) if (!m.inRoom(to[0] + Math.cos(a) * r * q, to[1] + Math.sin(a) * r * q)) { ok = false; break; }
      if (!ok || !clear(x, y, to[0], to[1])) continue;
      for (let j = 0; j < 8; j++) if (m.inRoom(x + Math.cos((j / 4) * Math.PI) * 1.6, y + Math.sin((j / 4) * Math.PI) * 1.6)) room++;
      const s = room + (r === 5.5 ? 2 : r === 7 ? 1.5 : r === 4 ? 1 : 0) + Math.abs(Math.sin(2 * a)) * 0.8; if (s > score) { score = s; best = [x, y]; }
    }
    return stand(best ? [best[0], best[1], eye] : [to[0] + 2, to[1] + 2, eye], to);
  };
  const corner = (): [T.Vector3, T.Vector3] => { // first look inside: the spot with the best clear view of what was marked
    const eye = Math.min(1.9, m.H * 0.55), all = scene.today.flatMap(i => i.at); let best: [number, number] = [c.x, c.y], aim: [number, number, number] = [c.x + 6, c.y + 4, eye], top = -1;
    for (let i = 1; i < 14; i++) for (let j = 1; j < 14; j++) {
      const x = c.x - m.W / 2 + (m.W * i) / 14, y = c.y - m.D / 2 + (m.D * j) / 14; if (![[2, 2], [-2, 2], [2, -2], [-2, -2]].every(([a, b]) => m.inRoom(x + a, y + b))) continue;
      const near = all.filter(q => { const d = Math.hypot(q[0] - x, q[1] - y); return d > 5 && d < 24 && clear(x, y, q[0], q[1]); }); if (!near.length) { if (top < 0) best = [x, y]; continue; }
      const mx = near.reduce((t, q) => t + q[0], 0) / near.length, my = near.reduce((t, q) => t + q[1], 0) / near.length, dir = Math.atan2(my - y, mx - x);
      const seen = near.filter(q => Math.cos(Math.atan2(q[1] - y, q[0] - x) - dir) > 0.8).length; if (seen > top) { top = seen; best = [x, y]; aim = [mx, my, m.H * 0.6]; }
    }
    return stand([...best, eye], aim);
  };

  /** Outside views sit a little high, clear of the buttons along the bottom. */
  const lens = () => { const W = stage.clientWidth, H = stage.clientHeight; if (look === 'in' || !W) cam.clearViewOffset(); else cam.setViewOffset(W, H, 0, 26, W, H); cam.updateProjectionMatrix(); };
  const apply = () => {
    const ins = look === 'in'; m.show(when, ins, off);
    m.mFrame.opacity = ins ? 1 : 0.3; m.mFrame.depthWrite = ins;
    sky.intensity = ins ? 1.1 : 2; sun.intensity = ins ? 0 : 2.3; lamp.intensity = ins ? 26 : 0;
    const fog = sc.fog as T.Fog; fog.near = ins ? 10 : 800; fog.far = ins ? 48 : 900;
    ctl.enableZoom = ctl.enablePan = !ins; ctl.rotateSpeed = ins ? -0.38 : 0.8; ctl.minPolarAngle = ins ? 0.9 : 0; ctl.maxPolarAngle = ins ? 2.3 : 1.45;
    ctl.minDistance = ins ? 0.01 : 7; ctl.maxDistance = ins ? 1 : 420; cam.fov = ins ? 68 : 36; lens(); ren.shadowMap.needsUpdate = true; dirty = true;
  };
  const step = (now: number) => { // the repairs go in one after another
    let busy = false;
    for (const g of m.grow) {
      const k = build === null ? 1 : Math.min(1, Math.max(0, (now - build) / 1000 - g.delay) / 0.8), e = 1 - (1 - k) ** 3; if (k < 1) busy = true;
      const o = g.o; if (g.axis === 'x') o.scale.x = Math.max(0.001, e); else if (g.axis === 'y') o.scale.y = Math.max(0.001, e);
      else if (g.axis === 'pop') o.scale.setScalar(k > 0 ? 1 : 0.0001); else { o.scale.setScalar(k > 0 ? 1 : 0.0001); o.position.y = (1 - e) * (look === 'in' ? 0.6 : 7); }
    }
    ren.shadowMap.needsUpdate = true; dirty = true; if (!busy) build = null;
  };
  const place = () => {
    const W = stage.clientWidth, Hh = stage.clientHeight;
    for (const b of Array.from(pins.children) as HTMLElement[]) {
      const p = b.dataset.p!.split(',').map(Number); v.copy(m.at(p[0], p[1], p[2])); const far = v.distanceTo(cam.position); v.project(cam);
      const ok = v.z < 1 && Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.02 && (look !== 'in' || far < 20);
      b.style.visibility = ok ? 'visible' : 'hidden'; b.style.transform = `translate(${((v.x + 1) * W) / 2}px,${((1 - v.y) * Hh) / 2}px)`;
    }
  };
  const frame = (now: number) => {
    if (fly) {
      const k = Math.min(1, (now - fly.s) / 900), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; cam.position.lerpVectors(fly.p0, fly.p1, e); ctl.target.lerpVectors(fly.t0, fly.t1, e);
      if (look === 'in') { v.copy(ctl.target).sub(cam.position).normalize().multiplyScalar(0.1); ctl.target.copy(cam.position).add(v); } if (k === 1) fly = null; dirty = true;
    }
    if (build !== null) step(now);
    ctl.update(); if (!dirty) return; dirty = false;
    for (const w of m.walls) { // fade a wall when you look at it from outside
      v.copy(cam.position).sub(m.at(w.x, w.y, 2)); const o = look === 'in' ? 1 : w.mid ? 0.4 : look === 'top' ? 1 : v.x * w.n[0] + v.z * w.n[1] > 0 ? 0.16 : 1;
      for (const q of w.mats) { q.opacity = o; q.depthWrite = o === 1; } for (const q of w.parts) q.castShadow = o === 1;
    }
    for (const f of m.foam) f.traverse(o => { const q = (o as T.Mesh).material as T.MeshStandardMaterial | undefined; if (q) { q.opacity = look === 'in' ? 1 : 0.35; q.depthWrite = look === 'in'; } });
    ren.render(sc, cam); place();
  };
  const loop = (now: number) => { if (!alive) return; frame(now); raf = requestAnimationFrame(loop); };
  const size = () => { const W = stage.clientWidth, H = stage.clientHeight; if (!W || !H) return; ren.setSize(W, H); cam.aspect = W / H; lens(); dirty = true; };
  const ro = new ResizeObserver(() => { size(); if (!sel && look !== 'in') goTo(...(look === 'top' ? top() : over()), true); }); ro.observe(stage);
  size(); apply(); goTo(...over(), true); step(0); raf = requestAnimationFrame(loop);

  return {
    setLook(l: Look) { const was = look; look = l; sel = null; apply(); goTo(...(l === 'in' ? corner() : l === 'top' ? top() : over()), l === 'in' || was === 'in'); },
    setWhen(w: When, o: string[]) { const play = w === 'plan' && when !== 'plan' && !still; when = w; off = o; apply(); build = play ? performance.now() : null; step(performance.now()); },
    pick(i: Item | null) {
      sel = i; dirty = true; const p = i?.at[0]; if (!i || !p) return;
      if (look === 'in') goTo(...standBy(p));
      else if (look === 'over') {
        const xs = i.at.map(q => q[0]), ys = i.at.map(q => q[1]), wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        const mid = m.at((Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2, Math.min(p[2], 3)), dir = cam.position.clone().sub(ctl.target); dir.y = Math.max(dir.y, Math.hypot(dir.x, dir.z) * 0.7);
        goTo(...fit(dir, mid, wide * 1.3 + 20, wide * 1.1 + 18));
      }
    },
    redraw() { dirty = true; },
    /** Tests drive the clock themselves. */
    finish() { if (fly) fly.s = -1e6; if (build !== null) build = -1e6; frame(performance.now()); },
    stop() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); ctl.dispose(); m.dispose(); ren.dispose(); ren.forceContextLoss(); ren.domElement.remove(); },
  };
}

export default function Crawl3DViewer({ scene, off, photos, logo, onClose }: { scene: Scene; off: string[]; photos: SpotPhoto[]; logo?: string; onClose: () => void }) {
  const [when, setWhen] = useState<When>('today'), [look, setLook] = useState<Look>('over'), [sel, setSel] = useState<string | null>(null);
  const [sizes, setSizes] = useState(true), [hint, setHint] = useState(true), [failed, setFailed] = useState(false), [big, setBig] = useState<SpotPhoto | null>(null);
  const stage = useRef<HTMLDivElement>(null), pins = useRef<HTMLDivElement>(null), eng = useRef<Engine | null>(null), root = useRef<HTMLDivElement>(null), aside = useRef<HTMLElement>(null);
  const offKey = off.join('|'), items = useMemo(() => itemsFor(scene, when, offKey ? offKey.split('|') : []), [scene, when, offKey]);
  const also = when === 'plan' ? scene.also.filter(a => !off.includes(a.pkg)) : [];
  const left = when === 'plan' ? leftOver(scene, off) : [];
  const item = items.find(i => i.key === sel) ?? null;
  const close = useRef(onClose); close.current = onClose;

  useEffect(() => {
    const was = document.activeElement as HTMLElement | null, scroll = document.body.style.overflow; document.body.style.overflow = 'hidden'; root.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); }; window.addEventListener('keydown', key);
    try { eng.current = start(stage.current!, pins.current!, scene, () => setHint(false)); if (import.meta.env.DEV) (window as unknown as { __c3d?: Engine }).__c3d = eng.current; } catch (e) { console.error('3D view', e); setFailed(true); }
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = scroll; eng.current?.stop(); eng.current = null; was?.focus?.(); };
  }, [scene]);
  useEffect(() => { eng.current?.setWhen(when, offKey ? offKey.split('|') : []); }, [when, offKey, scene]);
  useEffect(() => { eng.current?.redraw(); });

  const pick = (i: Item) => { setSel(i.key); setHint(false); eng.current?.pick(i); if (aside.current) aside.current.scrollTop = 0; };
  const go = (l: Look) => { setLook(l); setSel(null); setHint(true); eng.current?.setLook(l); };
  const flip = (w: When) => { // stay on the same spot when it has a before and an after
    setWhen(w); const next = itemsFor(scene, w, off); if (sel && !next.some(i => i.key === sel)) setSel(null);
  };
  const pinAt = (p: [number, number, number], i: Item): [number, number, number] => (look !== 'in' && i.key === 'hurt-subfloor' ? [p[0], p[1], scene.h + scene.jd + 2.4] : p);
  const pics = item ? photosFor(item, photos) : [], loose = photos.filter(p => !p.spot || !scene.today.some(i => i.marks.includes(p.spot!)));

  return createPortal(
    <div className={`c3d c3d-${when}`} ref={root} role="dialog" aria-modal="true" aria-label="Your crawl space in 3D" tabIndex={-1}>
      <header className="c3d-head">
        {logo && <img src={`data:image/png;base64,${logo}`} alt="" />}
        <div><strong>Your crawl space in 3D</strong><span>{scene.measured.sf.toLocaleString('en-US')} sq ft, from your inspection drawing</span></div>
        <button onClick={onClose}>Close</button>
      </header>
      <div className="c3d-stage" ref={stage} hidden={failed}>
        <div className="c3d-seg c3d-when" role="group" aria-label="Today or the plan">
          <button data-v="today" aria-pressed={when === 'today'} onClick={() => flip('today')}>Today</button>
          <button data-v="plan" aria-pressed={when === 'plan'} onClick={() => flip('plan')}>The plan</button>
        </div>
        <div ref={pins}>
          {sizes && look !== 'in' && scene.dims.map((d, i) => <span key={`d${i}`} className="c3d-dim" data-p={`${d.x + d.n[0] * 1.7},${d.y + d.n[1] * 1.7},0`}><i>{d.text}</i></span>)}
          {sizes && look !== 'in' && scene.names.map((d, i) => <span key={`n${i}`} className="c3d-dim c3d-name" data-p={`${d.x},${d.y},0`}><i>{d.text}</i></span>)}
          {items.flatMap((it, i) => it.at.map((p, j) => <button key={`${it.key}-${j}`} className={it.key === sel ? 'c3d-pin on' : 'c3d-pin'} data-p={pinAt(p, it).join(',')} aria-label={it.t} onClick={() => pick(it)}><i>{i + 1}</i></button>))}
        </div>
        {hint && <div className="c3d-hint">{look === 'in' ? 'Drag to look around. Tap a number to go there.' : 'Drag to turn, pinch or scroll to zoom. Tap a number.'}</div>}
        <div className="c3d-views">
          <div className="c3d-seg" role="group" aria-label="View">
            {([['over', 'Overview'], ['top', 'From above'], ['in', 'Go inside']] as [Look, string][]).map(([k, t]) => <button key={k} aria-pressed={look === k} onClick={() => go(k)}>{t}</button>)}
          </div>
          {look !== 'in' && <button className="c3d-size" aria-pressed={sizes} onClick={() => setSizes(!sizes)}>Sizes</button>}
        </div>
      </div>
      <aside ref={aside}>
        {failed && <p>This device could not draw the 3D model. The list below has the same findings and work.</p>}
        <div aria-live="polite">
          <h2>{item ? item.t : when === 'today' ? 'What we found' : 'What we would do'}</h2>
          {item ? item.d.map((d, i) => <p key={i}>{d.text}</p>)
            : <p>{when === 'today' ? 'This is the space under your floor, with the floor lifted off. Tap a number to see what the inspector marked there.' : 'The same space with the work on this proposal done. None of this work has been done yet. Tap a number to see each repair.'}</p>}
          {pics.length > 0 && <div className={pics.length > 1 ? 'c3d-ph' : 'c3d-ph one'}>{pics.map((p, i) => <button key={i} onClick={() => setBig(p)}><img src={p.url} alt={p.note || item!.t} />{when === 'plan' && <em>Photo from today</em>}{p.note && <span>{p.note}</span>}</button>)}</div>}
        </div>
        <ol>{items.map((it, i) => <li key={it.key}><button aria-current={it.key === sel} onClick={() => pick(it)}><b>{i + 1}</b><span>{it.t}</span></button></li>)}</ol>
        {also.length > 0 && <><h3>Also on this proposal</h3><ul>{also.map((a, i) => <li key={i}>{a.text}</li>)}</ul></>}
        {left.length > 0 && <><h3>Found, with no repair drawn on this proposal</h3><ul>{left.map(i => <li key={i.key}>{i.t}</li>)}</ul></>}
        {!item && when === 'today' && loose.length > 0 && <><h3>More photos of your home</h3><div className="c3d-ph">{loose.map((p, i) => <button key={i} onClick={() => setBig(p)}><img src={p.url} alt={p.note || 'Photo of the home'} />{p.note && <span>{p.note}</span>}</button>)}</div></>}
        <p className="c3d-fine">Illustration only, not an engineering plan. The outline, wall lengths, square feet and marked spots come from the inspector's drawing. Not on the drawing, so shown in a typical way: {scene.assumed.map((a, i) => (i ? a.charAt(0).toLowerCase() + a.slice(1) : a.charAt(0).toLowerCase() + a.slice(1))).join('; ')}.</p>
      </aside>
      {big && <div className="c3d-big" onClick={() => setBig(null)}><img src={big.url} alt={big.note} /><div><p>{big.note}</p><button onClick={() => setBig(null)}>Close photo</button></div></div>}
    </div>, document.body);
}
