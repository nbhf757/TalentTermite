import { useEffect, useState, type ReactNode } from 'react';
import { loadJobDetail, type JobDetail } from '../lib/jobDetail';
import { loadJobMaterials, type JobMats } from '../lib/boardMaterials';
import JobMaterialsBlock from '../components/JobMaterialsBlock';
import PrepSteps from '../components/PrepSteps';

const $ = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

/** Job detail (Nathan 2026-12-14): opened from a calendar block or a pipeline row. Read-only, except the prep steps (2026-12-24). */
export default function JobDetailSheet({ appointmentId, subscriptionId, name, onClose, initial }: {
  appointmentId?: string; subscriptionId?: string; name?: string | null; onClose: () => void; initial?: JobDetail;
}) {
  const [d, setD] = useState<JobDetail | null>(initial ?? null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (initial) return;
    loadJobDetail({ appointmentId, subscriptionId }).then(setD).catch(e => setErr((e as Error).message));
  }, [appointmentId, subscriptionId, initial]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // Prep steps show even when the job has no visit to load yet, which is when most of them get done.
  const sub = subscriptionId ?? d?.job?.subscription_id;
  const prep = sub ? <PrepSteps key={sub} subscriptionId={sub} /> : null;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet job-sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="Job details">
        {err ? <>{name && <h3 className="js-title">{name}</h3>}<p className="warn small">{err}</p>{prep}</> : !d ? <p className="muted">Loading…</p> : <Body d={d} prep={prep} />}
        <div className="sheet-actions"><button onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

function Body({ d, prep }: { d: JobDetail; prep: ReactNode }) {
  const c = d.customer;
  // Materials for this job (Nathan 2026-12-14), same numbers as Board > Materials.
  const [mats, setMats] = useState<JobMats | null | undefined>(undefined);
  useEffect(() => {
    const ids = [d.appointment_id, ...d.visits.map(v => v.appointment_id)];
    const days = [d.day, ...d.visits.map(v => v.day)];
    loadJobMaterials(ids, days).then(setMats).catch(() => setMats(null));
  }, [d]);
  const map = [c.address, c.city, 'VA'].filter(Boolean).join(', ');
  return (
    <>
      <h3 className="js-title">{c.name ?? 'Customer'}</h3>
      <div className="small">
        {map && <div><a href={`https://maps.google.com/?q=${encodeURIComponent(map)}`} target="_blank" rel="noreferrer">{map}</a></div>}
        <div className="muted">
          {c.phone && <><a href={`tel:${c.phone}`}>{c.phone}</a> · </>}
          {c.email && <><a href={`mailto:${c.email}`}>{c.email}</a> · </>}
          FieldRoutes customer #{c.id}
        </div>
      </div>

      <div className="js-box">
        <div className="row-between"><strong>{d.type_name}</strong><span className={`pill ${d.is_reservice ? 'cb' : ''}`}>{d.is_reservice ? 'Callback' : d.status_text}</span></div>
        <div className="small">{day(d.day)}{d.time_window ? ` · ${d.time_window}` : ''} · {d.crew !== 'Other' ? d.crew : ''}{d.tech_name ? ` (${d.tech_name})` : ''}</div>
        {d.est_value > 0 && <div className="small">This visit: <strong>{$(d.est_value)}</strong>{d.job_days > 1 ? ` (1 of ${d.job_days} crew-days on this job)` : ''}</div>}
      </div>

      {prep}

      {d.notes.map(n => (
        <div key={n.label} className="js-sec"><div className="js-label">{n.label}</div><div className="js-notes">{n.text}</div></div>
      ))}

      {d.job && (
        <div className="js-sec">
          <div className="js-label">The job</div>
          <div className="small">{d.job.service_type} · {d.job.status}{d.job.sold_date ? ` · sold ${day(d.job.sold_date.slice(0, 10))}` : ''}{d.job.sold_by ? ` by ${d.job.sold_by}` : ''}</div>
          {d.job.lines.length > 0 && (
            <table className="js-lines">
              <tbody>
                {d.job.lines.map((l, i) => (
                  <tr key={i}><td>{l.description}{l.category ? <span className="muted"> · {l.category}</span> : null}</td><td className="num">{l.quantity !== 1 ? `×${l.quantity}` : ''}</td><td className="num">{l.amount ? $(l.amount) : ''}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="row-between js-total"><span>Job price</span><strong>{$(d.job.value)}</strong></div>
          {d.invoice && <div className="row-between small"><span>Invoiced {$(d.invoice.total)}</span><span className={d.invoice.balance > 0.5 ? 'warn-text' : 'ok-text'}>{d.invoice.balance > 0.5 ? `${$(d.invoice.balance)} still owed` : 'Paid'}</span></div>}
        </div>
      )}

      <JobMaterialsBlock j={mats} />

      {d.visits.length > 1 && (
        <div className="js-sec">
          <div className="js-label">All visits on this job</div>
          {d.visits.map(v => (
            <div key={v.appointment_id} className={`row-between small js-visit${v.appointment_id === d.appointment_id ? ' here' : ''}`}>
              <span>{day(v.day)}{v.time_window ? ` ${v.time_window}` : ''} · {v.crew !== 'Other' ? v.crew : v.tech_name}</span>
              <span className="muted">{v.status_text}{v.est_value ? ` · ${$(v.est_value)}` : ''}</span>
            </div>
          ))}
        </div>
      )}
      <p className="small muted">Job details are a copy of FieldRoutes, refreshed every 30 minutes on weekdays. Change the job in FieldRoutes. Prep steps are saved only in this app.</p>
    </>
  );
}
