import { useEffect, useState } from 'react';
import { bonusLines, gaugePos, gaugeScale, loadBonus, slowLine, zoneFor, type Bonus, type BonusRow, type BonusRules } from '../lib/pestBonus';

const m = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const fmtWeek = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * "This week's bonus" (Nathan 2026-12-16): the tracker's weekly production bonus, live, with a Goldilocks level gauge
 * for production per hour. A tech sees their own; Mike Lemley and the owners see every tech (all = true).
 * Anyone else (office viewing as a tech) gets nothing: the card hides itself when the server says no.
 */
export default function PestBonus({ asTech, preview }: { asTech?: string; preview?: Bonus }) {
  const [b, setB] = useState<Bonus | null>(preview ?? null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (preview) return;
    setB(null); setHidden(false);
    loadBonus(asTech).then(setB).catch(() => setHidden(true));
  }, [asTech, preview]);
  if (hidden) return null;
  if (!b) return <section className="card"><p className="muted small">Loading this week's bonus…</p></section>;
  const cur = b.rows.filter(r => r.current && r.on_bonus);
  const last = b.rows.filter(r => !r.current && r.on_bonus);
  if (!cur.length) return null;

  const speed = b.rows.filter(r => r.current && r.speed_only);
  if (b.all) return (
    <section className="card">
      <h3 className="game-h">Weekly bonus, all techs</h3>
      <p className="game-sub">Week of {fmtWeek(b.week)} so far. Only Mike, the office managers and the owners see this list.</p>
      {cur.map(r => <TechLine key={r.tech} r={r} rules={b.rules} last={last.find(x => x.tech === r.tech)} />)}
      {speed.map(r => <TechLine key={r.tech} r={r} rules={b.rules} />)}
      <Footnote rules={b.rules} />
    </section>
  );

  const r = cur[0], prev = last[0];
  const z = zoneFor(r.per_hour, b.rules);
  return (
    <section className="card bonus-card">
      <h3 className="game-h">This week's bonus</h3>
      <p className="game-sub">Week of {fmtWeek(b.week)}, {r.days} day{r.days === 1 ? '' : 's'} so far</p>
      <div className="bonus-big">
        <div><div className="bonus-val">{m(r.bonus)}</div><div className="small muted">bonus so far</div></div>
        <div><div className="bonus-val dark">{m(r.production)}</div><div className="small muted">production</div></div>
        <div><div className="bonus-val dark">{r.hours}</div><div className="small muted">hours{r.hours_src === 'estimate' ? ' (est.)' : ''}</div></div>
      </div>
      <Level perHour={r.per_hour} rules={b.rules} />
      <div className="bonus-zone" style={{ borderColor: z.color }}>
        <b style={{ color: z.color }}>{r.per_hour != null ? `$${r.per_hour}/hr · ` : ''}{z.label}</b>
        <div className="small">{z.tip}</div>
      </div>
      <details className="bonus-how">
        <summary className="small">How it's figured</summary>
        {bonusLines(r, b.rules).map((l, i) => <div key={i} className="small">{l}</div>)}
        <div className="small muted">At ${b.rules.target}/hr this production is {r.goal_hours} hours of work.</div>
      </details>
      {prev && <p className="small muted" style={{ marginBottom: 0 }}>Last week: {m(prev.bonus)} bonus on {m(prev.production)} · {prev.per_hour != null ? `$${prev.per_hour}/hr` : '–'}</p>}
      <Footnote rules={b.rules} />
    </section>
  );
}

/** The level-bubble gauge: slow | sweet spot | fast | rushing, with a bubble at this week's $/hr. */
function Level({ perHour, rules }: { perHour: number | null; rules: BonusRules }) {
  const s = gaugeScale(rules);
  const z = zoneFor(perHour, rules);
  return (
    <div className="bonus-level" aria-label={`Production per hour ${perHour ?? 'none yet'}: ${z.label}`}>
      <div className="bonus-tube">
        <span style={{ left: 0, width: `${s.crawlEnd}%`, background: '#fecaca' }} />
        <span style={{ left: `${s.crawlEnd}%`, width: `${s.slowEnd - s.crawlEnd}%`, background: '#fde68a' }} />
        <span style={{ left: `${s.slowEnd}%`, width: `${s.sweetEnd - s.slowEnd}%`, background: '#bbf7d0' }} />
        <span style={{ left: `${s.sweetEnd}%`, width: `${s.fastEnd - s.sweetEnd}%`, background: '#fde68a' }} />
        <span style={{ left: `${s.fastEnd}%`, width: `${100 - s.fastEnd}%`, background: '#fecaca' }} />
        <i className="bonus-bubble" style={{ left: `${gaugePos(perHour, rules)}%`, borderColor: z.color }} />
      </div>
      <div className="bonus-ticks small muted">
        <span style={{ left: `${s.crawlEnd}%` }}>${slowLine(rules)}</span>
        <span style={{ left: `${s.slowEnd}%` }}>${rules.low}</span>
        <span style={{ left: `${s.sweetEnd}%` }}>${rules.high}</span>
        <span style={{ left: `${s.fastEnd}%` }}>${rules.rush}</span>
      </div>
      <div className="bonus-labels small"><span className="bad">Too slow</span><span className="ok">Sweet spot</span><span className="bad">Rushing</span></div>
    </div>
  );
}

function TechLine({ r, rules, last }: { r: BonusRow; rules: BonusRules; last?: BonusRow }) {
  const z = zoneFor(r.per_hour, rules);
  return (
    <div className="bonus-line">
      <div className="row-between">
        <strong>{r.tech}</strong>
        {r.speed_only ? <span className="small muted">speed only, not on this bonus</span>
          : <span><b>{m(r.bonus)}</b> <span className="small muted">bonus</span></span>}
      </div>
      <div className="small muted">{m(r.production)} on {r.hours} h{r.hours_src === 'estimate' ? ' (est.)' : ''} · <b style={{ color: z.color }}>{r.per_hour != null ? `$${r.per_hour}/hr` : '–'} {z.label.toLowerCase()}</b>
        {last && !r.speed_only ? ` · last week ${m(last.bonus)}` : ''}</div>
      <Level perHour={r.per_hour} rules={rules} />
    </div>
  );
}

function Footnote({ rules }: { rules: BonusRules }) {
  return <p className="small muted" style={{ marginBottom: 0 }}>
    Bonus = {rules.pct}% of production minus hourly wages (${rules.rate}/hr, {rules.ot_mult}x past {rules.ot_after} h). Live numbers are estimates
    from FieldRoutes and truck GPS; hours switch to your payroll hours once they're loaded. The office's weekly report is what pays.
  </p>;
}
