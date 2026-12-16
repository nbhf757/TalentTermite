import { useEffect, useMemo, useState } from 'react';
import { todayET } from '../lib/board';
import {
  LEAD_PERIODS, OVERHEAD, UNATTRIBUTED, leadPeriodRange, loadLeads, saveSpend, summarizeLeads,
  type ChannelStat, type LeadPeriodKey, type LeadRow, type SpendRow,
} from '../lib/leads';

const $ = (v: number | null) => (v == null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));
const pct = (v: number | null) => (v == null ? '–' : `${v}%`);
const x = (v: number | null) => (v == null ? '–' : `$${v.toFixed(2)}`);
const shortDay = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', timeZone: 'UTC' }) : '');
const monthLabel = (m: string) => new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Leads by source (Nathan 2026-12-15): admin + manager. Loads, then hands the rows to LeadsView. */
export default function LeadsBySource({ canEditSpend }: { canEditSpend: boolean }) {
  const today = todayET();
  const [period, setPeriod] = useState<LeadPeriodKey>('last_3');
  const range = useMemo(() => leadPeriodRange(period, today), [period, today]);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadLeads>> | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => { setData(null); setErr(''); loadLeads(range.from, range.to).then(setData).catch(e => setErr((e as Error).message)); }, [range, tick]);
  return (
    <>
      <div className="chips">
        {LEAD_PERIODS.map(p => <button key={p.key} className={period === p.key ? 'primary' : ''} onClick={() => setPeriod(p.key)}>{p.label}</button>)}
      </div>
      {err ? <p className="warn small">{err}</p> : !data ? <p className="muted">Loading…</p>
        : <LeadsView leads={data.leads} spend={data.spend} from={range.from} to={range.to} today={today} syncedAt={data.syncedAt}
            onSaveSpend={canEditSpend ? async (m, c, a, how, note) => { await saveSpend(m, c, a, how, note); setTick(t => t + 1); } : undefined} />}
    </>
  );
}

type SaveSpend = (month: string, channel: string, amount: number, how: SpendRow['how'], note: string | null) => Promise<void>;

export function LeadsView({ leads, spend, from, to, today, syncedAt, onSaveSpend }: {
  leads: LeadRow[]; spend: SpendRow[]; from: string; to: string; today: string; syncedAt?: string; onSaveSpend?: SaveSpend;
}) {
  const s = useMemo(() => summarizeLeads(leads, spend, from, to), [leads, spend, from, to]);
  const [open, setOpen] = useState<string | null>(null);
  const recent = to >= today;
  return (
    <>
      <p className="small muted">{shortDay(from)} to {shortDay(to)}. A lead is a customer added to FieldRoutes, grouped by its "Source". Booked = sales or WDI visit within 90 days; sold = anything signed within 6 months. Spend is from QuickBooks. Updated {syncedAt ? new Date(syncedAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'}. Tap a source for its leads.</p>
      <div className="table-wrap">
        <table className="score">
          <thead>
            <tr>
              <th>Source</th><th>Leads</th><th title="Sales or WDI visit within 90 days">Booked</th><th title="Proposal sent (app, SmarterLaunch, ArcSite) on or after the day the lead came in">Quoted</th><th title="Signed anything with a value within 6 months">Sold</th>
              <th>Booked %</th><th title="Sold ÷ leads">Sold / leads</th><th title="Quoted leads that signed ÷ quoted leads">Sold / quoted</th><th>Sold $</th><th title="Median days from lead to signed">Days to sale</th>
              <th>Spend</th><th>Cost / lead</th><th>Cost / booking</th><th>Cost / sale</th><th title="Sold $ for each $1 spent">Sold $ per $1</th>
            </tr>
          </thead>
          <tbody>
            {s.rows.map(r => <Row key={r.channel} r={r} active={open === r.channel} onClick={() => setOpen(open === r.channel ? null : r.channel)} />)}
            <Row r={s.paidTotal} total />
            <Row r={s.total} total />
          </tbody>
        </table>
      </div>
      {s.overhead.length > 0 && <p className="small muted">All sources' spend also includes {s.overhead.map(o => `${$(o.amount)} ${o.channel === UNATTRIBUTED ? 'of print, signs, truck wraps and email' : 'of Barnett work that isn\'t new leads (existing-customer appointments, back-office AI)'}`).join(' and ')}. These aren't charged to any source.</p>}
      <p className="small muted">Many sales (pest and termite plans) are signed without a proposal, so Sold can be higher than Quoted. ArcSite proposals are tied to a customer by street address when ArcSite has no FieldRoutes id; about 1 in 5 can't be matched, so Quoted runs a little low. SmarterLaunch and ArcSite proposals go back to Nov 2025.</p>
      <p className="small muted"><strong>Not full data:</strong> January to March has 70 to 95 leads a month with no source in FieldRoutes ("Not recorded"), so those months undercount every source. Talent AI (Barnett) leads were only tagged from June. QuickBooks has no website spend before May. Ad charges on cards outside QuickBooks only show if entered below.</p>
      {recent && <p className="small muted">Leads from the last few weeks are still being worked, so this month's booked and sold numbers will rise.</p>}
      {open && <LeadList channel={open} leads={s.leads.filter(l => l.channel === open)} />}
      <SpendTable spend={spend} from={from} to={to} onSave={onSaveSpend} />
    </>
  );
}

function Row({ r, onClick, active, total }: { r: ChannelStat; onClick?: () => void; active?: boolean; total?: boolean }) {
  return (
    <tr className={`${total ? 'total-row' : ''}${active ? ' active' : ''}`} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      <td>{r.channel}</td><td>{r.leads}</td><td>{r.booked}</td><td>{r.quoted}</td><td>{r.sold}</td>
      <td>{pct(r.bookRate)}</td><td>{pct(r.soldPerLead)}</td><td>{pct(r.soldPerQuoted)}</td><td>{$(r.soldValue)}</td><td>{r.daysToSale == null ? '–' : Math.round(r.daysToSale)}</td>
      <td>{$(r.spend)}</td><td>{$(r.costPerLead)}</td><td>{$(r.costPerBooked)}</td><td>{$(r.costPerSale)}</td>
      <td className={r.returnPerDollar != null && r.returnPerDollar < 1 ? 'warn-text' : ''}>{x(r.returnPerDollar)}</td>
    </tr>
  );
}

const TYPE: Record<string, string> = { '31': 'inspection', '75': 'foundation insp.', '57': '2nd opinion', '1481': 'sit-down' };
function LeadList({ channel, leads }: { channel: string; leads: LeadRow[] }) {
  const sources = [...new Set(leads.map(l => l.source ?? '(none)'))];
  return (
    <section className="card">
      <strong>{channel} ({leads.length})</strong>
      {sources.length > 1 && <div className="small muted">FieldRoutes sources: {sources.slice(0, 12).join(', ')}{sources.length > 12 ? ` and ${sources.length - 12} more` : ''}</div>}
      {leads.length === 0 && <div className="small muted">No leads with this source in the period.</div>}
      {leads.slice(0, 150).map(l => (
        <div key={l.customer_id} className="small">
          {shortDay(l.added_on)} · {l.name || 'Customer'}{l.city ? `, ${l.city}` : ''} <span className="muted">#{l.customer_id}</span>
          {l.booked_on ? <> · booked {shortDay(l.booked_on)}{l.booked_type && TYPE[l.booked_type] ? ` (${TYPE[l.booked_type]})` : ''}</> : <span className="muted"> · not booked</span>}
          {l.quoted_on && <> · quoted {shortDay(l.quoted_on)}{l.quoted_amount ? ` ${$(Number(l.quoted_amount))}` : ''}</>}
          {l.sold_count > 0 && <> · <strong>sold {$(Number(l.sold_value))}</strong></>}
        </div>
      ))}
      {leads.length > 150 && <div className="small muted">Showing the newest 150.</div>}
    </section>
  );
}

/** Monthly spend by channel. Admins can change a month's number (e.g. TowneBank card charges QuickBooks doesn't see). */
function SpendTable({ spend, from, to, onSave }: { spend: SpendRow[]; from: string; to: string; onSave?: SaveSpend }) {
  const months = useMemo(() => {
    const out: string[] = []; const d = new Date(`${from.slice(0, 7)}-01T12:00:00Z`);
    while (d.toISOString().slice(0, 7) <= to.slice(0, 7)) { out.push(d.toISOString().slice(0, 10)); d.setUTCMonth(d.getUTCMonth() + 1); }
    return out;
  }, [from, to]);
  const channels = [...new Set(spend.map(s => s.channel))].sort((a, b) => (OVERHEAD.indexOf(a) - OVERHEAD.indexOf(b) || a.localeCompare(b)));
  const cell = (m: string, c: string) => spend.find(s => s.month.slice(0, 7) === m.slice(0, 7) && s.channel === c);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  async function edit(m: string, c: string, row?: SpendRow) {
    if (!onSave) return;
    const cur = row ? String(row.amount) : '';
    const v = window.prompt(`${c}, ${monthLabel(m)}${row?.how === 'per_lead' ? ' (price per lead)' : ''}`, cur);
    if (v == null || v.trim() === cur) return;
    const n = Number(v.replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0) { setMsg('Enter a dollar amount.'); return; }
    setBusy(`${m}|${c}`); setMsg('');
    try { await onSave(m, c, n, row?.how === 'per_lead' ? 'per_lead' : 'manual', row?.note ?? null); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  }
  if (!channels.length) return null;
  return (
    <section className="card">
      <strong>Ad spend by month</strong>
      <div className="small muted">From QuickBooks "Advertising and Promotion", by vendor. TowneBank card charges don't reach QuickBooks, so anything paid on those cards is missing until it's typed in here.{onSave ? ' Tap a number to change it.' : ''}</div>
      <div className="table-wrap">
        <table className="score">
          <thead><tr><th>Channel</th>{months.map(m => <th key={m}>{monthLabel(m)}</th>)}</tr></thead>
          <tbody>
            {channels.map(c => (
              <tr key={c}>
                <td>{c}</td>
                {months.map(m => {
                  const r = cell(m, c);
                  const label = !r ? '–' : r.how === 'per_lead' ? `${$(Number(r.amount))}/lead` : $(Number(r.amount));
                  return <td key={m} title={r?.note ?? undefined} onClick={onSave ? () => edit(m, c, r) : undefined} style={onSave ? { cursor: 'pointer' } : undefined}>
                    {busy === `${m}|${c}` ? '…' : label}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p className="warn small">{msg}</p>}
    </section>
  );
}
