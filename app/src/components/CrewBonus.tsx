import { CrewBanner } from './CrewCrest';
import { useEffect, useState } from 'react';
import { checks, loadBonus, monthPace, tierPay, tips, waitingRisk, type BonusData } from '../lib/crewBonus';

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const fmtClock = (t?: string) => { if (!t) return '–'; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`; };
const dayShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });

/**
 * "Your bonus this month" on the crew lead's scoreboard (Nathan 2026-12-16). Private: the server only returns the
 * lead's own crew (owners can pick any crew); if the call is refused (office, GM) the card hides itself.
 */
export default function CrewBonus({ crew, preview, initial, onOpenJob }: { crew?: string; preview?: BonusData; initial?: BonusData; onOpenJob?: (id: string) => void }) {
  const [b, setB] = useState<BonusData | null>(preview ?? initial ?? null);
  const [pick, setPick] = useState<string | undefined>(initial?.crew ?? crew);
  const [open, setOpen] = useState<'checkin' | 'callbacks' | null>(null);
  useEffect(() => { if (!preview && !(initial && pick === initial.crew)) loadBonus(pick).then(setB).catch(() => setB(null)); }, [preview, initial, pick]);
  if (!b) return null;

  const tiers = b.rules.tiers;
  const next = b.next;
  const nextChecks = next ? checks(b, next) : [];
  const nowChecks = checks(b, b.tier ?? tiers[tiers.length - 1]);
  const risk = waitingRisk(b);
  const counted = b.callback_list.filter(c => c.status === 'counted' || c.status === 'waiting');

  return (
    <section className="card bonus">
      <CrewBanner crew={b.crew} sub="Crew lead bonus" />
      <div className="row-between">
        <h3 className="game-h">💵 Your bonus · {monthName(b.month)}</h3>
        {b.boss && b.crews && <select value={b.crew} onChange={e => setPick(e.target.value)}>{b.crews.map(c => <option key={c}>{c}</option>)}</select>}
      </div>
      <p className="game-sub">Only you{b.boss ? ` (${b.crew}'s lead)` : ''} and the owners see this. Month to date, through {dayShort(b.through)}.</p>

      <div className="bonus-hero">
        <div className={`bonus-tier${b.tier ? '' : ' none'}`}><b>{b.tier ? `${b.tier.pct}%` : '0%'}</b><span>tier now</span></div>
        <div className="bonus-pay">
          <b>{money(b.tier_bonus)}</b>
          <span className="small muted">{b.tier ? `${b.tier.pct}% of your ${b.rules.lead_production_pct}% production bonus (${money(b.production_bonus)})` : 'No tier yet this month'}</span>
          {next && <span className="small">Next: <b>{next.pct}%</b> = {money(tierPay(b, next))} so far</span>}
        </div>
      </div>

      <div className="bonus-ladder">{[...tiers].reverse().map(t => (
        <span key={t.pct} className={`bonus-step${b.tier?.pct === t.pct ? ' on' : ''}${b.tier && t.pct < b.tier.pct ? ' past' : ''}`}>{t.pct}%</span>))}</div>

      <div className="bonus-improve">
        <h4>How to raise your bonus</h4>
        {tips(b).map((t, i) => <div key={i} className="bonus-tip"><span className="i">{t.icon}</span><div><b>{t.title}</b><div className="small">{t.why}</div></div></div>)}
        <div className="bonus-worth small">At this month's pace, each tier is worth about:{' '}
          {[...tiers].reverse().map(t => <span key={t.pct} className={b.tier?.pct === t.pct ? 'on' : ''}>{t.pct}% = {money(monthPace(b) * t.pct / 100)}</span>)}</div>
      </div>

      <div className="small muted bonus-prod">{money(b.production)} finished work · {b.jobs} jobs · {Math.round(b.man_hours)} man-hours</div>

      <div className="bonus-checks">
        {(next ? nextChecks : nowChecks).map(c => (
          <div key={c.key} className={`bonus-check ${c.ok ? 'b-ok' : c.outThisMonth ? 'b-out' : 'b-miss'}`}
               role={c.key !== 'pace' ? 'button' : undefined} onClick={() => c.key !== 'pace' && setOpen(open === c.key ? null : c.key as 'checkin' | 'callbacks')}>
            <span className="i">{c.ok ? '✓' : c.outThisMonth ? '✕' : '○'}</span>
            <div><div>{c.label}{c.key !== 'pace' ? <span className="muted"> ›</span> : null}</div>
              <div className="small muted">{next ? `${next.pct}% tier needs ${c.need}` : `Top tier: ${c.need}`}</div>
              {c.howTo && <div className={`small ${c.ok ? 'muted' : 'warn-text'}`}>{c.howTo}</div>}</div>
          </div>))}
      </div>

      {open === 'checkin' && <div className="bonus-list">
        <div className="small"><b>Counted jobs not checked in/out within {b.rules.checkin_tolerance_min} min of the truck</b></div>
        {b.compliance_misses.length === 0 ? <div className="small ok-text">None this month. 👍</div> : b.compliance_misses.map((m, i) => (
          <div key={i} className="small bonus-row"><span>{dayShort(m.day)} {m.customer?.replace(/^\d{5} /, '')}</span>
            <span className="muted">truck {fmtClock(m.gps_in)}–{fmtClock(m.gps_out)} · FR {fmtClock(m.fr_in)}–{fmtClock(m.fr_out)}</span></div>))}
        {b.compliance_no_gps > 0 && <div className="small muted">{b.compliance_no_gps} job{b.compliance_no_gps === 1 ? '' : 's'} had no truck GPS at the house and aren't graded.</div>}
      </div>}

      {open === 'callbacks' && <div className="bonus-list">
        <div className="small"><b>Callbacks on your crew's work</b> (only ones the service manager marks as workmanship count)</div>
        {counted.length === 0 ? <div className="small ok-text">None this month. 👍</div> : counted.map((c, i) => (
          <div key={i} className="small bonus-row"><span>{dayShort(c.day)} {c.customer?.replace(/^\d{5} /, '')}</span>
            <span className={c.status === 'counted' ? 'cb-text' : 'muted'}>{c.status === 'counted' ? 'counts' : 'waiting on review'}</span></div>))}
      </div>}

      {(b.shared_jobs ?? []).length > 0 && <div className="bonus-list bonus-shared">
        <div><b>🤝 Shared jobs: tap the items your crew did</b></div>
        <div className="small muted">When two crews work a job, each crew gets the price of the items its lead taps on the job card. Items nobody taps are split evenly by day.</div>
        {b.shared_jobs!.map((j, i) => (
          <button key={i} className="bonus-row link-row" onClick={() => onOpenJob?.(j.ids[j.ids.length - 1])} disabled={!onOpenJob}>
            <span>{j.customer?.replace(/^\d{5} /, '')} <span className="muted small">· with {(j.with ?? []).join(', ')}</span></span>
            <span className="small">{money(j.credit)} to you{j.untapped > 0 ? <span className="warn-text"> · {money(j.untapped)} not tapped yet ›</span> : ' ✓'}</span>
          </button>))}
      </div>}

      {risk && <p className="small warn-text bonus-risk">⚠️ {b.callbacks_waiting} return visit{b.callbacks_waiting === 1 ? ' is' : 's are'} waiting on the service manager's review. If {b.callbacks_waiting === 1 ? 'it counts' : 'they all count'}, callbacks go to {risk.rate}% and your tier would be {risk.tier ? `${risk.tier.pct}%` : '0%'}.</p>}

      <p className="small muted" style={{ marginBottom: 0 }}>
        {b.man_hours_payroll > 0 ? `Hours: payroll where posted, truck GPS estimate since.` : `Hours are a truck GPS estimate (first truck out to last truck back + 30 min, × ${b.headcount}) until payroll posts.`}
        {' '}Updates through the day from FieldRoutes and truck GPS{b.gps_synced ? ` (last ${b.gps_synced})` : ''}. Final numbers come from the office at month end.</p>
    </section>
  );
}
