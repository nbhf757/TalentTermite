import { useEffect, useState } from 'react';
import PestGame from './PestGame';
import { boardRange, loadBoard, rankText, timeRuleText, type Board, type Row } from '../lib/pest';

const $ = (v?: number) => (v == null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));
const n = (v?: number) => (v == null ? '–' : String(v));
const RANGES = [{ key: 'week', label: 'This week' }, { key: 'month', label: 'This month' }, { key: 'last_month', label: 'Last month' }] as const;
type RangeKey = typeof RANGES[number]['key'];

/** The pest scoreboard. Lead/office: every tech in full. Tech: own numbers + rank only against the others. */
/** part: on a tech's page the game goes first ('top') and the older stat tiles go last ('more'). Default: both. */
export default function PestBoard({ today, preview, asTech, part }: { today: string; preview?: Board; asTech?: string; part?: 'top' | 'more' }) {
  const [range, setRange] = useState<RangeKey>('month');
  const [data, setData] = useState<Board | null>(preview ?? null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (preview) return;
    const r = boardRange(range, today);
    setData(null);
    loadBoard(r.from, r.to, asTech).then(setData).catch(e => setErr((e as Error).message));
  }, [range, today, preview, asTech]);

  const chips = (
    <div className="chips" style={{ marginTop: 6 }}>
      {RANGES.map(r => <button key={r.key} className={range === r.key ? 'primary' : ''} onClick={() => setRange(r.key)}>{r.label}</button>)}
    </div>
  );
  // Techs (and "View as tech") get the game; the older stat tiles stay one tap away (Nathan 2026-12-15 redesign).
  if (part === 'more' && (!data || data.full || preview)) return null;
  if (data && !data.full && !preview) return (
    <>
      {part !== 'more' && <PestGame today={today} asTech={asTech} />}
      {part !== 'top' && <section className="card">
        <details className="pest-more">
          <summary><strong>More stats</strong> <span className="small muted">production, follow-ups, Sentricon</span></summary>
          {chips}
          <MyStanding b={data} />
        </details>
      </section>}
    </>
  );
  if (!data && part) return part === 'top' ? <section className="card"><p className="muted small">Loading your scoreboard…</p>{err && <p className="warn-text small">{err}</p>}</section> : null;
  return (
    <>
    <section className="card">
      <div style={{ marginTop: 8 }}>
        <strong>Scoreboard</strong>
        <div className="chips" style={{ marginTop: 6 }}>
          {RANGES.map(r => <button key={r.key} className={range === r.key ? 'primary' : ''} onClick={() => setRange(r.key)}>{r.label}</button>)}
        </div>
      </div>
      {err && <p className="warn-text small">{err}</p>}
      {!data ? <p className="muted small">Loading…</p> : data.full ? <FullTable b={data} /> : <MyStanding b={data} />}
      <p className="small muted" style={{ marginBottom: 0 }}>
        From FieldRoutes and truck GPS, nothing to enter. Follow-ups count against whoever did that customer's last regular service.
        {data?.dollars ? ' Revenue per hour = value of completed visits (plan visits at their yearly value ÷ visits a year) ÷ hours from leaving home to getting back (GPS; FieldRoutes check-ins when there is no GPS). Today is left out of $/hr until the day is over.' : ''}
      </p>
    </section>
    {data?.full && !preview && <PestGame today={today} leaderboardOnly />}
    </>
  );
}

function MyStanding({ b }: { b: Board }) {
  const me = b.rows.find(r => r.me);
  if (!me) return <p className="muted small">No stops on your route in this period yet.</p>;
  const tiles: { label: string; value: string; rank: number; sub?: string }[] = [
    { label: b.dollars ? 'Revenue per hour' : 'Production per hour', value: b.dollars ? $(me.per_hour) : '', rank: me.rank_per_hour },
    { label: 'Follow-ups', value: `${n(me.followups)}`, rank: me.rank_followups, sub: me.followup_pct != null ? `${me.followup_pct}% of your stops (fewer is better)` : undefined },
    { label: 'Leads sent', value: n(me.leads), rank: me.rank_leads, sub: me.leads_sold ? `${me.leads_sold} sold` : undefined },
    ...(me.time_pct != null && me.rank_time ? [{ label: 'Time on site accuracy', value: `${me.time_pct}%`, rank: me.rank_time,
      sub: `${n(me.time_on ?? undefined)} of ${n(me.time_scored ?? undefined)} visits on target${me.time_rushed ? `, ${me.time_rushed} rushed` : ''}` }] : []),
  ];
  return (
    <>
      <div className="pest-tiles">
        {tiles.map(t => (
          <div key={t.label} className={`pest-tile${t.rank === 1 ? ' top' : ''}`}>
            <div className="small muted">{t.label}</div>
            <div className="pest-rank">{t.rank === 1 ? '🥇 ' : ''}{rankText(t.rank, me.of)}</div>
            {t.value && <div className="pest-val">{t.value}</div>}
            {t.sub && <div className="small muted">{t.sub}</div>}
          </div>
        ))}
      </div>
      {me.sen_routed ? <p className="small">Sentricon checks: {me.sen_done} of {me.sen_routed} done.</p> : null}
      <Standings rows={b.rows} />
      <TimeBoard b={b} />
      <LeadBoard rows={b.rows} />
      <CreditBoard rows={b.rows} />
    </>
  );
}

/** Where everyone falls, names and order only (Nathan 2026-12-15: "the high level of where they fall"). */
function Standings({ rows }: { rows: Row[] }) {
  const order = [...rows].sort((a, b) => a.rank_per_hour - b.rank_per_hour || a.tech.localeCompare(b.tech));
  return (
    <div className="pest-standings">
      <h4 className="pest-standings-h">Team standings (production per hour)</h4>
      <ol>{order.map(r => <li key={r.tech} className={r.me ? 'me' : ''}>{r.tech}{r.me ? ' (you)' : ''}</li>)}</ol>
    </div>
  );
}

/** Everyone's lead count (Nathan 2026-12-15: techs see each other's referrals, "that would inspire competition"). */
function LeadBoard({ rows }: { rows: Row[] }) {
  const order = [...rows].sort((a, b) => (b.leads ?? 0) - (a.leads ?? 0) || (b.leads_sold ?? 0) - (a.leads_sold ?? 0) || a.tech.localeCompare(b.tech));
  return (
    <div className="pest-standings">
      <h4 className="pest-standings-h">Leads sent this period</h4>
      <ol>{order.map(r => (
        <li key={r.tech} className={r.me ? 'me' : ''}>
          {r.tech}{r.me ? ' (you)' : ''}: {r.leads ?? 0} sent{r.leads_sold ? `, ${r.leads_sold} sold` : ''}
        </li>
      ))}</ol>
    </div>
  );
}

/** Sales credit leaderboard (Nathan 2026-12-15): 20% of what each tech's leads sold for, visible to every tech. */
function CreditBoard({ rows }: { rows: Row[] }) {
  const order = [...rows].sort((a, b) => (b.sales_credit ?? 0) - (a.sales_credit ?? 0) || a.tech.localeCompare(b.tech));
  return (
    <div className="pest-standings">
      <h4 className="pest-standings-h">Sales credit this period <span className="muted small">(20% of what your leads sold)</span></h4>
      <ol>{order.map(r => (
        <li key={r.tech} className={r.me ? 'me' : ''}>{r.tech}{r.me ? ' (you)' : ''}: {$(r.sales_credit ?? 0)}</li>
      ))}</ol>
    </div>
  );
}

/** Time on site accuracy scorecard, every tech's score (Nathan 2026-12-15: all techs see each other's scores). */
function TimeBoard({ b }: { b: Board }) {
  const rows = b.rows.filter(r => r.time_pct != null);
  if (!rows.length) return null;
  const order = [...rows].sort((a, c) => (c.time_pct ?? 0) - (a.time_pct ?? 0) || a.tech.localeCompare(c.tech));
  const goal = b.time_rule?.goal ?? 80;
  return (
    <div className="pest-standings">
      <h4 className="pest-standings-h">Time on site accuracy <span className="muted small">(goal {goal}%)</span></h4>
      <ol>{order.map(r => (
        <li key={r.tech} className={r.me ? 'me' : ''}>
          {r.tech}{r.me ? ' (you)' : ''}: {r.time_pct}%{(r.time_pct ?? 0) >= goal ? ' ✓' : ''}
          <span className="muted">{r.time_rushed ? ` · ${r.time_rushed} rushed` : ''}</span>
        </li>
      ))}</ol>
      <p className="small muted pest-rule">{timeRuleText(b.time_rule)}</p>
    </div>
  );
}

function FullTable({ b }: { b: Board }) {
  const total = b.rows.reduce((a, r) => ({ rev: a.rev + (r.revenue ?? 0), done: a.done + (r.done ?? 0), leads: a.leads + (r.leads ?? 0) }), { rev: 0, done: 0, leads: 0 });
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="results pest-table">
        <thead><tr>
          <th>Tech</th>{b.dollars && <th>$/hr</th>}<th>Stops/day</th><th>Done</th><th>Follow-ups</th><th>Time on target</th><th>Rushed</th><th>Sentricon</th><th>Leads (sold)</th><th>Sales credit</th><th>Referral pay</th>{b.dollars && <th>Revenue</th>}<th>Hours</th>
        </tr></thead>
        <tbody>
          {b.rows.map(r => (
            <tr key={r.tech}>
              <td>{r.rank_per_hour === 1 ? '🥇 ' : ''}{r.tech}</td>
              {b.dollars && <td><strong>{$(r.per_hour)}</strong></td>}
              <td>{n(r.stops_per_day)}</td>
              <td>{n(r.done)}{r.routed && r.routed > (r.done ?? 0) ? <span className="muted"> / {r.routed}</span> : null}</td>
              <td>{n(r.followups)}{r.followup_pct != null ? <span className="muted"> ({r.followup_pct}%)</span> : null}</td>
              <td>{r.time_pct != null ? `${r.time_pct}% (${r.time_on}/${r.time_scored})` : '–'}</td>
              <td>{r.time_rushed ?? '–'}</td>
              <td>{r.sen_routed ? `${r.sen_done}/${r.sen_routed}` : '–'}</td>
              <td>{n(r.leads)}{r.leads_sold ? ` (${r.leads_sold})` : ''}</td>
              <td>{$(r.sales_credit ?? 0)}</td>
              <td>{r.bonus != null ? `$${Math.round(r.bonus).toLocaleString('en-US')}` : '–'}</td>
              {b.dollars && <td>{$(r.revenue)}</td>}
              <td>{n(r.hours)}{r.gps_days != null && r.days ? <span className="muted small"> {r.gps_days < r.days ? `(${r.days - r.gps_days}d no GPS)` : ''}</span> : null}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td><strong>Team</strong></td>{b.dollars && <td />}<td /><td>{total.done}</td><td /><td /><td /><td /><td>{total.leads}</td><td /><td />{b.dollars && <td>{$(total.rev)}</td>}<td /></tr></tfoot>
      </table>
      <p className="small muted">{timeRuleText(b.time_rule)}</p>
    </div>
  );
}
