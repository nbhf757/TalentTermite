import { useEffect, useState } from 'react';
import { closeRate, loadMonthStats, summarizeMonth, type RepMonth } from '../lib/monthStats';
const $ = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** "This month so far": your proposals written, sold, dollars sold and close rate; the team and each rep for managers and the office. */
export default function MonthStrip({ myId }: { myId: string }) {
  const [rows, setRows] = useState<RepMonth[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { loadMonthStats().then(setRows).catch(() => setRows(null)); }, []);
  if (!rows) return null;
  const { mine, team, others } = summarizeMonth(rows, myId);
  const cell = (r: RepMonth) => {
    const rate = closeRate(r);
    return <>
      <div><span>Written</span><strong>{r.written}</strong></div>
      <div><span>Sold</span><strong>{r.sold}</strong></div>
      <div><span>Sold $</span><strong>{$(r.sold_total)}</strong></div>
      <div><span>Close rate</span><strong>{rate == null ? '–' : `${rate}%`}</strong></div>
    </>;
  };
  return (
    <section className="month-strip">
      <div className="ms-head">This month so far{team ? ' (you)' : ''}</div>
      <div className="ms-cells">{cell(mine)}</div>
      {team && <>
        <button className="link small" onClick={() => setOpen(!open)}>{open ? 'Hide team' : `Team: ${team.sold} sold, ${$(team.sold_total)}`}</button>
        {open && <table className="results ms-team"><thead><tr><th>Rep</th><th>Written</th><th>Sold</th><th>Sold $</th><th>Close</th></tr></thead><tbody>
          {others.map(r => <tr key={r.rep_id}><td>{r.rep_name}</td><td>{r.written}</td><td>{r.sold}</td><td>{$(r.sold_total)}</td><td>{closeRate(r) == null ? '–' : `${closeRate(r)}%`}</td></tr>)}
          <tr className="ms-total"><td>Team</td><td>{team.written}</td><td>{team.sold}</td><td>{$(team.sold_total)}</td><td>{closeRate(team) == null ? '–' : `${closeRate(team)}%`}</td></tr>
        </tbody></table>}
      </>}
    </section>
  );
}
