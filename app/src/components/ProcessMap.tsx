import { useEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import { C, days, findings, OWNER_COLOR, pct, PHASES, placeSoftware, ringAngle, ringPoint, ringSoftware, software, stepX, STREAMS, T, typicalDays, wrap, type MapData, type Owner, type Placed, type Step, type StreamKey } from '../lib/processMap';
import './processMap.css';

type Layout = 'line' | 'ring';
type ColorBy = 'phase' | 'owner';
type View = { steps: Step[]; m: MapData; colorBy: ColorBy; future: boolean; sel: string | null; hot: string | null; pick: (id: string) => void; point: (key: string | null) => void };

const colorOf = (st: Step, by: ColorBy) => (by === 'phase' ? PHASES[st.phase].color : OWNER_COLOR[st.owner]);

function Pick<K extends string>({ label, value, options, onChange }: { label: string; value: K; options: [K, string][]; onChange: (v: K) => void }) {
  return (
    <div className="pm-pick" role="group" aria-label={label}>
      <span>{label}</span>
      <div>{options.map(([k, t]) => <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)}>{t}</button>)}</div>
    </div>
  );
}

/** Talent's process map (Nathan 2026-12-24), after Heartwood's VSM: the two layouts, color by step or by who, software now or later. */
export default function ProcessMap({ data: m }: { data: MapData }) {
  const [stream, setStream] = useState<StreamKey>('home');
  const [layout, setLayout] = useState<Layout>('line');
  const [colorBy, setColorBy] = useState<ColorBy>('phase');
  const [soft, setSoft] = useState<'now' | 'later'>('now');
  const [sel, setSel] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; y: number; l: number; t: number; moved: boolean } | null>(null);

  const st = STREAMS[stream];
  const width = layout === 'line' ? stepX(st.steps.length - 1) + T.box + 40 : C.w;
  const height = layout === 'line' ? 650 : C.h;
  const fit = () => Math.min(1, ((box.current?.clientWidth ?? 1000) - 2) / width, (window.innerHeight * 0.82) / height);
  // The line opens at reading size; the ring opens whole on a computer, and big enough to read on a phone.
  useEffect(() => { setZoom(layout === 'line' ? 1 : Math.max(0.62, fit())); if (box.current) box.current.scrollLeft = 0; }, [layout, stream]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (id: string) => { if (!drag.current?.moved) setSel(id === sel ? null : id); };
  const show = (id: string) => {
    setSel(id);
    const i = st.steps.findIndex(x => x.id === id), el = box.current;
    if (!el) return;
    const x = layout === 'line' ? stepX(i) + T.box / 2 : ringPoint(ringAngle(i, st.steps.length)).x;
    el.scrollTo({ left: x * zoom - el.clientWidth / 2, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    detail.current?.scrollIntoView({ block: 'nearest' });
  };
  // Mouse: drag the background to move. Touch already scrolls by itself.
  const down = (e: PE) => { const el = box.current!; drag.current = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop, moved: false } : null; };
  const move = (e: PE) => {
    const d = drag.current;
    if (!d || e.buttons !== 1) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 5) d.moved = true;
    if (d.moved) { box.current!.scrollLeft = d.l - (e.clientX - d.x); box.current!.scrollTop = d.t - (e.clientY - d.y); }
  };

  const view: View = { steps: st.steps, m, colorBy, future: soft === 'later', sel, hot, pick, point: setHot };
  const step = st.steps.find(x => x.id === sel);
  const owners = [...new Set(st.steps.map(x => x.owner))];
  const phases = [...new Set(st.steps.map(x => x.phase))];
  const tools = m.tools, made = tools.app + tools.arcsite + tools.smarterlaunch;
  return (
    <div className="pm">
      <div className="pm-bar">
        <Pick label="Show" value={stream} options={[['home', 'Homeowner jobs'], ['re', 'Real estate jobs']]} onChange={k => { setStream(k); setSel(null); }} />
        <Pick label="Layout" value={layout} options={[['line', 'Traditional'], ['ring', 'Circular']]} onChange={setLayout} />
        <Pick label="Color by" value={colorBy} options={[['phase', 'Phase'], ['owner', 'Who']]} onChange={setColorBy} />
        <Pick label="Software" value={soft} options={[['now', 'Today'], ['later', 'After the switch']]} onChange={setSoft} />
        <div className="pm-zoom">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(0.25, z - 0.15))}>−</button>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(1.75, z + 0.15))}>+</button>
          <button type="button" onClick={() => setZoom(Math.max(0.2, fit()))}>Fit</button>
        </div>
      </div>
      <div className="pm-key">
        {colorBy === 'phase' ? phases.map(p => <span key={p}><i style={{ background: PHASES[p].color }} />{PHASES[p].name}</span>)
          : owners.map(o => <span key={o}><i style={{ background: OWNER_COLOR[o] }} />{o}</span>)}
        <span><i className="ring" />Where work gets stuck</span>
      </div>
      <div className="pm-canvas" ref={box} onPointerDown={down} onPointerMove={move} tabIndex={0} aria-label="Map. Scroll sideways to follow the steps.">
        <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`${st.name}, ${st.steps.length} steps`}>
          <defs><marker id="pm-tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#c3c9ce" /></marker></defs>
          {layout === 'line' ? <Line v={view} stream={stream} /> : <Ring v={view} />}
        </svg>
      </div>
      {step ? <Detail step={step} n={st.steps.indexOf(step) + 1} m={m} stream={stream} future={soft === 'later'} close={() => setSel(null)} refTo={detail} />
        : <p className="pm-hint">Drag or scroll to move along the map. Tap a step to see how it is measured and what would help.</p>}
      <section className="pm-stuck" aria-label="Where work gets stuck">
        <h3>Where {stream === 'home' ? 'homeowner' : 'real estate'} work gets stuck</h3>
        <div>
          {findings(stream, m).map(f => (
            <button key={f.step} type="button" onClick={() => show(f.step)}>
              <strong>{f.big}</strong><span>{f.text}</span><em>Show step {st.steps.findIndex(x => x.id === f.step) + 1}</em>
            </button>
          ))}
        </div>
      </section>
      {made > 0 && (
        <section className="pm-tools">
          <h3>Proposals still made outside the app</h3>
          <p>In the last 30 days, {pct(tools.app, made)}% of proposals were made in the Talent app. ArcSite and SmarterLaunch can go once this is close to all of them.</p>
          {([['Talent app', tools.app], ['ArcSite', tools.arcsite], ['SmarterLaunch', tools.smarterlaunch]] as const).map(([n, c]) => (
            <div key={n} className={`pm-tool${n === 'Talent app' ? ' ours' : ''}`}><span>{n}</span><b style={{ width: `${(c / Math.max(tools.app, tools.arcsite, tools.smarterlaunch)) * 100}%` }} /><strong>{c}</strong></div>
          ))}
        </section>
      )}
    </div>
  );
}

function Detail({ step, n, m, stream, future, close, refTo }: { step: Step; n: number; m: MapData; stream: StreamKey; future: boolean; close: () => void; refTo: React.RefObject<HTMLElement> }) {
  const loss = step.loss?.(m), wait = step.wait?.(m), d90 = step.id === 'work' ? m.done[stream]?.days90 : null;
  return (
    <section className="pm-detail" ref={refTo} aria-live="polite">
      <header><h3>{n}. {step.name}</h3><button type="button" onClick={close}>Close</button></header>
      <p>{step.what}</p>
      <dl>
        <div><dt>Who</dt><dd>{step.owner}</dd></div>
        <div><dt>Software</dt><dd>{software(step, future).join(', ')}</dd></div>
        {step.now && <div><dt>Right now</dt><dd>{step.now(m)}</dd></div>}
        {step.wait && <div><dt>Typical wait</dt><dd>{days(wait)}{d90 ? `, and nine in ten within ${Math.round(d90)} days` : ''}</dd></div>}
        {loss && <div><dt>Stops here</dt><dd>{pct(loss.n, loss.of)}% ({loss.n} of {loss.of})</dd></div>}
        {step.untracked && <div className="miss"><dt>Not tracked</dt><dd>{step.untracked}</dd></div>}
        {step.how && <div className="wide"><dt>How it is measured</dt><dd>{step.how}</dd></div>}
        {step.help && <div className="wide"><dt>What would help</dt><dd>{step.help}</dd></div>}
      </dl>
    </section>
  );
}

/** Buttons made of SVG shapes: click, Enter or Space. */
const press = (go: () => void) => ({ role: 'button', tabIndex: 0, onClick: go, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } } });
const lit = (v: View, sw: Placed, i: number) => v.hot === `s:${v.steps[i].id}` || v.hot === `w:${sw.name}` || v.sel === v.steps[i].id;

function Line({ v, stream }: { v: View; stream: StreamKey }) {
  const { steps, m } = v, src = STREAMS[stream];
  const sw = useMemo(() => placeSoftware(steps, v.future), [steps, v.future]);
  const end = stepX(steps.length - 1) + T.box, y = T.boxY, mid = y + T.boxH / 2;
  const groups = [...new Set(steps.map(x => x.phase))].map(p => ({ p, a: steps.findIndex(x => x.phase === p), b: steps.map(x => x.phase).lastIndexOf(p) }));
  const hi = T.ladderY, lo = T.ladderY + 44;
  const ladder = steps.map((_, i) => `L${stepX(i)} ${hi}V${lo}H${stepX(i) + T.box}V${hi}`).join('');
  return (
    <g className="pm-line">
      <rect x={T.left - 14} y="14" width={end - T.left + 28} height="184" rx="12" className="pm-info" />
      <text x={T.left} y="34" className="pm-cap">Software each step uses</text>
      {sw.map(w => w.steps.map(i => <path key={w.name + i} d={`M${w.x + 72} ${w.y + 36}L${stepX(i) + T.box / 2} ${y - 34}`} className={`pm-wire${lit(v, w, i) ? ' on' : ''}`} />))}
      {sw.map(w => (
        <g key={w.name} className={`pm-sw${v.hot === `w:${w.name}` ? ' on' : ''}${w.name === 'Talent app' ? ' ours' : ''}`} onPointerEnter={() => v.point(`w:${w.name}`)} onPointerLeave={() => v.point(null)}>
          <rect x={w.x} y={w.y} width="144" height="36" rx="7" />
          <text x={w.x + 11} y={w.y + 23}>{w.name}</text><text x={w.x + 133} y={w.y + 23} textAnchor="end" className="n">{w.steps.length}</text>
        </g>
      ))}

      <path d={`M16 ${y + 88}V${y - 14}l34 -20v20l34 -20v20l34 -20v20h34V${y + 88}z`} className="pm-factory" />
      <text x="84" y={y + 10} textAnchor="middle" className="pm-src">{src.source}</text>
      {src.sources.map((t, i) => <text key={t} x="84" y={y + 29 + i * 16} textAnchor="middle" className="pm-srcs">{t}</text>)}
      <path d={`M154 ${mid}H${T.left - 6}`} className="pm-flow" markerEnd="url(#pm-tip)" />

      {groups.map(g => (
        <g key={g.p}>
          <rect x={stepX(g.a)} y={y - 34} width={stepX(g.b) + T.box - stepX(g.a)} height="24" rx="5" fill={PHASES[g.p].color} opacity={v.colorBy === 'phase' ? 1 : 0.45} />
          <text x={stepX(g.a) + 10} y={y - 17} className="pm-phase">{PHASES[g.p].name}</text>
        </g>
      ))}

      {steps.map((st, i) => {
        const x = stepX(i), pile = st.pile?.(m), wait = st.wait?.(m), loss = st.loss?.(m), gx = x - (T.pitch - T.box) / 2;
        const now = wrap(st.now ? st.now(m) : st.untracked ? 'Not tracked yet' : 'No count', 21).slice(0, 3);
        const rows: [string, string, string][] = [
          ['Wait', st.wait ? days(wait) : 'not tracked', st.wait ? 'ok' : 'none'],
          ['Stops here', loss ? `${pct(loss.n, loss.of)}%` : 'not tracked', loss ? 'bad' : 'none'],
        ];
        return (
          <g key={st.id}>
            {i > 0 && <path d={`M${x - (T.pitch - T.box) + 6} ${mid}H${x - 8}`} className="pm-flow" markerEnd="url(#pm-tip)" />}
            {pile !== undefined && (
              <g className={`pm-pile${st.stuck ? ' stuck' : ''}`}>
                <path d={`M${gx} ${T.rowY}L${gx + 29} ${T.rowY + 50}H${gx - 29}z`} />
                <text x={gx} y={T.rowY + 43} textAnchor="middle">{pile}</text>
                <text x={gx} y={T.rowY + 66} textAnchor="middle" className="w">waiting</text>
              </g>
            )}
            <g {...press(() => v.pick(st.id))} aria-label={`Step ${i + 1}: ${st.name}`} className={`pm-step${v.sel === st.id ? ' sel' : ''}`} onPointerEnter={() => v.point(`s:${st.id}`)} onPointerLeave={() => v.point(null)}>
              {st.stuck && <rect x={x - 5} y={y - 5} width={T.box + 10} height={T.boxH + 10} rx="11" className="pm-ring" />}
              <rect x={x} y={y} width={T.box} height={T.boxH} rx="8" fill={colorOf(st, v.colorBy)} className="body" />
              <text x={x + 12} y={y + 25} className="num">{i + 1}</text>
              {wrap(st.name, 14).map((t, k) => <text key={k} x={x + (i > 8 ? 38 : 30)} y={y + 25 + k * 18} className="name">{t}</text>)}
              <Who x={x + 12} y={y + 68} owner={st.owner} />
              <rect x={x} y={T.rowY - 2} width={T.box} height="126" rx="6" className="pm-data" stroke={colorOf(st, v.colorBy)} />
              {now.map((t, k) => <text key={k} x={x + 10} y={T.rowY + 17 + k * 17} className={st.now ? 'now' : 'now miss'}>{t}</text>)}
              {rows.map(([a, b, c], k) => (
                <g key={a}>
                  <path d={`M${x} ${T.rowY + 66 + k * 30}h${T.box}`} className="rule" />
                  <text x={x + 10} y={T.rowY + 86 + k * 30} className="lab">{a}</text>
                  <text x={x + T.box - 9} y={T.rowY + 86 + k * 30} textAnchor="end" className={`val ${c}`}>{b}</text>
                </g>
              ))}
            </g>
            <text x={gx} y={hi - 9} textAnchor="middle" className={st.wait ? 'pm-lad ok' : 'pm-lad'}>{st.wait ? days(wait) : ''}</text>
            <text x={x + T.box / 2} y={lo + 18} textAnchor="middle" className="pm-lad">{i + 1}</text>
          </g>
        );
      })}
      <text x="16" y={hi - 10} className="pm-cap">Time ladder</text>
      <text x="16" y={hi + 26} className="pm-total">About {typicalDays(stream, m)} days</text>
      <text x="16" y={hi + 44} className="pm-srcs">start to finished job</text>
      <path d={`M16 ${hi}${ladder}`} className="pm-ladder" />
    </g>
  );
}

function Who({ x, y, owner }: { x: number; y: number; owner: Owner }) {
  return <g className="pm-who"><circle cx={x + 5} cy={y - 1} r="5" fill={OWNER_COLOR[owner]} /><text x={x + 16} y={y + 4}>{owner}</text></g>;
}

function Ring({ v }: { v: View }) {
  const { steps, m } = v, n = steps.length;
  const sw = useMemo(() => ringSoftware(steps, v.future), [steps, v.future]);
  return (
    <g className="pm-circle">
      {sw.map(w => w.steps.map(i => { const p = ringPoint(ringAngle(i, n)); return <path key={w.name + i} d={`M${w.x} ${w.y}L${p.x} ${p.y}`} className={`pm-wire${lit(v, w, i) ? ' on' : ''}`} />; }))}
      {sw.map(w => (
        <g key={w.name} className={`pm-dot${v.hot === `w:${w.name}` ? ' on' : ''}${w.name === 'Talent app' ? ' ours' : ''}`} onPointerEnter={() => v.point(`w:${w.name}`)} onPointerLeave={() => v.point(null)}>
          <circle cx={w.x} cy={w.y} r={6 + w.steps.length} /><text x={w.x} y={w.y + 23 + w.steps.length} textAnchor="middle">{w.name}</text>
        </g>
      ))}
      {steps.map((st, i) => {
        const a = ringAngle(i, n), p = ringPoint(a), q = ringPoint(ringAngle(i + 1, n)), len = Math.hypot(q.x - p.x, q.y - p.y);
        const ux = (q.x - p.x) / len, uy = (q.y - p.y) / len, cos = Math.cos(a), side = Math.abs(cos) < 0.3 ? 'middle' : cos > 0 ? 'start' : 'end';
        const first = i === 0 || steps[i - 1].phase !== st.phase;
        const name = wrap(st.name, 18), sub = wrap(st.now ? st.now(m) : 'Not tracked yet', side === 'middle' ? 20 : 26).slice(0, 2);
        const lines = [...(first ? [{ t: PHASES[st.phase].name, c: 'ph' }] : []), ...name.map(t => ({ t, c: 'nm' })), ...sub.map(t => ({ t, c: st.now ? 'sb' : 'sb miss' }))];
        const lx = p.x + (side === 'middle' ? cos * 30 : Math.sign(cos) * 38), top = side === 'middle' ? (Math.sin(a) < 0 ? p.y - 38 - (lines.length - 1) * 16 : p.y + 44) : p.y - ((lines.length - 1) * 16) / 2 + 5 + Math.sin(a) * (Math.abs(cos) < 0.85 ? 34 : 10);
        return (
          <g key={st.id}>
            <path d={`M${p.x + ux * 28} ${p.y + uy * 28}L${q.x - ux * 30} ${q.y - uy * 30}`} className="pm-flow" strokeDasharray={i === n - 1 ? '5 5' : undefined} markerEnd="url(#pm-tip)" />
            <g {...press(() => v.pick(st.id))} aria-label={`Step ${i + 1}: ${st.name}`} className={`pm-step${v.sel === st.id ? ' sel' : ''}`} onPointerEnter={() => v.point(`s:${st.id}`)} onPointerLeave={() => v.point(null)}>
              {st.stuck && <circle cx={p.x} cy={p.y} r="27" className="pm-ring" />}
              <circle cx={p.x} cy={p.y} r="21" fill={colorOf(st, v.colorBy)} className="body" />
              <text x={p.x} y={p.y + 5} textAnchor="middle" className="num">{i + 1}</text>
              {lines.map((l, k) => <text key={k} x={lx} y={top + k * 16} textAnchor={side} className={l.c} style={l.c === 'ph' ? { fill: `color-mix(in srgb, ${PHASES[st.phase].color} 55%, white)` } : undefined}>{l.t}</text>)}
            </g>
          </g>
        );
      })}
    </g>
  );
}
