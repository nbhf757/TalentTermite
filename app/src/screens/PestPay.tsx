import { useCallback, useEffect, useState } from 'react';
import { todayET } from '../lib/board';
import { boardRange, findingLabel, loadReferralPay, markReferralPaid, money, payTotals, statusLabel, undoReferralPaid,
  type PayLead, type PayRow, type ReferralPay } from '../lib/pest';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric' });
const ymd = (s: string) => { const [y, m, d] = s.split('-'); return `${Number(m)}/${Number(d)}/${y.slice(2)}`; };
type Range = 'month' | 'last_month' | 'year';

/** Tech leads + referral pay (Nathan 2026-12-18): every lead each pest tech sent and the referral pay owed.
 *  Only Nathan, John and Lindsey (the server refuses anyone else). "Owed now" is everything earned to date minus what the
 *  office marked paid here, so it carries across months until someone pays it. */
export default function PestPay({ preview }: { preview?: ReferralPay }) {
  const today = todayET();
  const [range, setRange] = useState<Range>('month');
  const [data, setData] = useState<ReferralPay | null>(preview ?? null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const span = range === 'year' ? { from: `${today.slice(0, 4)}-01-01`, to: today } : boardRange(range, today);
  const load = useCallback(() => {
    if (preview) return;
    loadReferralPay(span.from, span.to).then(setData).catch(e => setErr((e as Error).message));
  }, [preview, span.from, span.to]);
  useEffect(load, [load]);
  if (err) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!data) return <div className="screen"><p className="muted">Loading tech leads and pay…</p></div>;
  const t = payTotals(data.rows);
  const r = data.rules;
  return (
    <div className="screen">
      <div className="chips" style={{ margin: '0 0 8px' }}>
        <button className={range === 'month' ? 'primary' : ''} onClick={() => setRange('month')}>This month</button>
        <button className={range === 'last_month' ? 'primary' : ''} onClick={() => setRange('last_month')}>Last month</button>
        <button className={range === 'year' ? 'primary' : ''} onClick={() => setRange('year')}>This year</button>
      </div>
      <div className="pest-tiles">
        <div className="pest-tile top"><div className="small muted">Owed now (all techs)</div><div className="pest-val">{money(t.owed)}</div></div>
        <div className="pest-tile"><div className="small muted">Leads sent</div><div className="pest-val">{t.sent}</div><div className="small muted">{t.counted} count</div></div>
        <div className="pest-tile"><div className="small muted">Leads sold</div><div className="pest-val">{t.sold}</div></div>
        <div className="pest-tile"><div className="small muted">Pay earned {ymd(data.from)}–{ymd(data.to)}</div><div className="pest-val">{money(t.earned)}</div></div>
      </div>
      <p className="small muted">Pay = ${r.set_pay} for every {r.set_size} leads that count, plus {r.commission_pct}% of the {r.credit_pct}% sales credit on sold leads
        (a $10,000 sale = ${(10000 * r.credit_pct / 100 * r.commission_pct / 100).toLocaleString('en-US')}). <strong>Owed now</strong> is everything earned to date minus what's been marked paid below, so it carries over until paid.</p>
      <div className="table-wrap">
        <table className="pay-table">
          <thead><tr><th>Tech</th><th>Sent</th><th>Count</th><th>Booked</th><th>Sold</th><th>$50 sets</th><th>Sale pay</th><th>Earned</th><th>Owed now</th><th></th></tr></thead>
          <tbody>
            {data.rows.map(row => (
              <TechRow key={row.tech} row={row} open={open === row.tech} onToggle={() => setOpen(open === row.tech ? null : row.tech)}
                leads={data.leads.filter(l => l.tech === row.tech)} payouts={data.payouts.filter(p => p.tech === row.tech)}
                setSize={r.set_size} preview={!!preview} onChanged={load} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">Tap a tech to see their leads and mark them paid. Booked and sold fill in on their own from FieldRoutes and app proposals; to mark a lead No sale or that it doesn't count, use Sales &gt; Tech leads.</p>
    </div>
  );
}

function TechRow({ row, open, onToggle, leads, payouts, setSize, preview, onChanged }: {
  row: PayRow; open: boolean; onToggle: () => void; leads: PayLead[]; payouts: ReferralPay['payouts']; setSize: number;
  preview: boolean; onChanged: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const owed = Number(row.owed);
  const pay = async () => {
    const amt = Number((amount || String(owed)).replace(/[$,]/g, ''));
    if (!(amt > 0)) { setErr('Type an amount.'); return; }
    setBusy(true); setErr('');
    try { if (!preview) await markReferralPaid(row.tech, amt, note); setAmount(''); setNote(''); onChanged(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const undo = async (id: string) => {
    setBusy(true); setErr('');
    try { if (!preview) await undoReferralPaid(id); onChanged(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <tr className={`pay-row${open ? ' open' : ''}`} onClick={onToggle}>
        <td><strong>{row.tech}</strong>{row.toward_next > 0 && <div className="small muted">{row.toward_next} of {setSize} toward next $50</div>}</td>
        <td>{row.sent}</td>
        <td>{row.counted}{row.not_counted > 0 && <span className="small muted"> ({row.not_counted} no)</span>}</td>
        <td>{row.booked}</td>
        <td>{row.sold}{row.sales_credit > 0 && <div className="small muted">{money(row.sales_credit)} credit</div>}</td>
        <td>{money(row.set_pay)}</td>
        <td>{money(row.sold_pay)}</td>
        <td>{money(row.earned)}</td>
        <td className={owed > 0 ? 'owed' : 'muted'}><strong>{money(owed)}</strong></td>
        <td className="small">{open ? '▲' : '▼'}</td>
      </tr>
      {open && (
        <tr className="pay-detail"><td colSpan={10}>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Earned to date {money(row.earned_to_date)} · paid {money(row.paid_to_date)}{row.last_paid ? ` (last ${ymd(row.last_paid)})` : ''}
          </div>
          {leads.length === 0 ? <p className="small muted">No leads in this period.</p> : (
            <ul className="pay-leads">
              {leads.map(l => (
                <li key={l.id}>
                  <span className="muted">{day(l.at)}</span> <strong>{l.customer ?? 'Customer'}</strong>
                  {l.address && <span className="muted"> · {l.address}</span>}
                  {' '}<span className={`pest-status ${l.status}`}>{statusLabel(l.status)}</span>
                  {l.status === 'sold' && l.sold_amount != null && <> {money(l.sold_amount)}</>}
                  {!l.counts && <span className="warn-text"> · doesn't count{l.not_counted ? `: ${l.not_counted}` : ''}</span>}
                  {l.findings.length > 0 && <div className="small muted">{l.findings.map(findingLabel).join(', ')}</div>}
                </li>
              ))}
            </ul>
          )}
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label className="small">Amount paid<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder={owed > 0 ? money(owed) : '$'} /></label>
            <label className="small">Note<input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. 12/26 payroll" /></label>
          </div>
          <button className="primary" disabled={busy || (owed <= 0 && !amount)} onClick={pay}>
            {amount ? `Mark ${money(Number(amount.replace(/[$,]/g, '')) || 0)} paid` : owed > 0 ? `Mark ${money(owed)} paid` : 'Nothing owed'}
          </button>
          {payouts.length > 0 && (
            <ul className="pay-leads small" style={{ marginTop: 8 }}>
              {payouts.map(p => (
                <li key={p.id}>Paid {money(p.amount)} on {ymd(p.paid_on)}{p.by ? ` by ${p.by}` : ''}{p.note ? ` · ${p.note}` : ''}
                  {' '}<button className="link small" disabled={busy} onClick={() => undo(p.id)}>Undo</button></li>
              ))}
            </ul>
          )}
          {err && <p className="warn-text small">{err}</p>}
        </td></tr>
      )}
    </>
  );
}
