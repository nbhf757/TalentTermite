// Job detail for the Board (Nathan 2026-12-14): tap a calendar block or pipeline row to see what's on the job.
// Read-only, from the schedule-sync copies of FieldRoutes (admin/manager/office can read them).
import { supabase } from './supabase';

type Raw = Record<string, unknown>;
export type JobLine = { description: string; quantity: number; amount: number; category: string };
export type JobVisit = { appointment_id: string; day: string; crew: string; tech_name: string | null; type_name: string | null; status_text: string; time_window: string; est_value: number };
export type JobDetail = {
  appointment_id: string; day: string; type_name: string | null; status_text: string; crew: string; tech_name: string | null;
  time_window: string; est_value: number; job_days: number; is_reservice: boolean;
  customer: { id: string; name: string | null; address: string | null; city: string | null; phone: string | null; email: string | null };
  notes: { label: string; text: string }[];
  job: null | { subscription_id: string; service_type: string; status: string; sold_date: string | null; value: number; quote: number | null; sold_by: string | null; lines: JobLine[] };
  visits: JobVisit[];
  invoice: null | { total: number; balance: number };
};

const s = (v: unknown) => (v == null ? '' : String(v)).trim();
const n = (v: unknown) => Number(v ?? 0) || 0;

/** FieldRoutes add-ons on the job's subscription, as job lines (discounts kept, so the lines add up to the price). */
export function jobLines(addOns: unknown): JobLine[] {
  if (!Array.isArray(addOns)) return [];
  return addOns.map((a: Raw) => ({ description: s(a.description) || s(a.code) || 'Item', quantity: n(a.quantity) || 1, amount: n(a.amount), category: s(a.category) }));
}

/** Notes worth reading on a visit: the scope the office typed, then office and tech notes, without blanks or repeats. */
export function visitNotes(raw: Raw | null | undefined): { label: string; text: string }[] {
  if (!raw) return [];
  const out: { label: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const [k, label] of [['appointmentNotes', 'Appointment notes'], ['officeNotes', 'Office notes'], ['notes', 'Tech notes']] as const) {
    const t = s(raw[k]);
    if (t && !seen.has(t)) { seen.add(t); out.push({ label, text: t }); }
  }
  return out;
}

const db = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };
const VCOLS = 'appointment_id,day,status_text,crew,tech_name,type_name,est_value,job_days,job_anchor,is_reservice,customer_id,customer_name,address,city,subscription_id,raw';

/** Everything about one visit and the job it belongs to. Pass an appointment, or a job's subscription (pipeline rows). */
export async function loadJobDetail(key: { appointmentId?: string; subscriptionId?: string }): Promise<JobDetail> {
  const sb = db();
  let apptId = key.appointmentId;
  if (!apptId && key.subscriptionId) {
    const { data } = await sb.from('sched_subs').select('raw').eq('subscription_id', key.subscriptionId).maybeSingle();
    apptId = s((data?.raw as Raw | undefined)?.initialAppointmentID);
  }
  if (!apptId) throw new Error('This job has no visit in the synced schedule yet.');
  const { data: a, error } = await sb.from('sched_appt_value').select(VCOLS).eq('appointment_id', apptId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!a) throw new Error('That visit is outside the synced dates (10 days back to 30 ahead).');

  // The job: this visit's own one-time subscription, or (for an extra day booked on its own) the job it was matched to.
  let subId = s(a.subscription_id);
  let anchor = s(a.job_anchor) || null;
  if (anchor && anchor !== a.appointment_id) {
    const { data: an } = await sb.from('sched_appts').select('subscription_id').eq('appointment_id', anchor).maybeSingle();
    if (an?.subscription_id) subId = s(an.subscription_id);
  }
  const hasSub = subId && subId !== '-1' && subId !== '0';
  const [cust, sub, tix] = await Promise.all([
    sb.from('sched_customers').select('customer_id,name,address,city,phone,email').eq('customer_id', a.customer_id).maybeSingle(),
    hasSub ? sb.from('sched_subs').select('subscription_id,frequency,raw').eq('subscription_id', subId).maybeSingle() : Promise.resolve({ data: null }),
    hasSub ? sb.from('sched_tickets').select('total,balance').eq('subscription_id', subId) : Promise.resolve({ data: null }),
  ]);
  const sr = (sub.data?.raw ?? null) as Raw | null;
  const oneTime = !!sub.data && Number(sub.data.frequency) === 0;
  if (!anchor && oneTime) anchor = s(sr?.initialAppointmentID) || null;

  const [visits, soldBy] = await Promise.all([
    anchor ? sb.from('sched_appt_value').select('appointment_id,day,crew,tech_name,type_name,status_text,est_value,raw').or(`job_anchor.eq.${anchor},appointment_id.eq.${anchor}`).order('day')
      : Promise.resolve({ data: null }),
    s(sr?.soldBy) && s(sr?.soldBy) !== '0' ? sb.from('sched_appts').select('tech_name').eq('tech_id', s(sr?.soldBy)).not('tech_name', 'is', null).limit(1) : Promise.resolve({ data: null }),
  ]);
  const tk = (tix.data ?? []) as { total: number; balance: number }[];
  const raw = a.raw as Raw;
  return {
    appointment_id: a.appointment_id, day: a.day, type_name: a.type_name, status_text: a.status_text, crew: a.crew, tech_name: a.tech_name,
    time_window: s(raw?.timeWindow), est_value: n(a.est_value), job_days: n(a.job_days) || 1, is_reservice: !!a.is_reservice,
    customer: { id: s(a.customer_id), name: cust.data?.name ?? a.customer_name, address: cust.data?.address ?? a.address, city: cust.data?.city ?? a.city, phone: cust.data?.phone ?? null, email: cust.data?.email ?? null },
    notes: visitNotes(raw),
    job: oneTime && sr ? {
      subscription_id: subId, service_type: s(sr.serviceType), status: s(sr.initialStatusText),
      sold_date: s(sr.leadDateClosed) || s(sr.dateAdded).slice(0, 10) || null,
      value: n(sr.contractValue) || n(sr.initialServiceTotal), quote: n(sr.initialQuote) || null,
      sold_by: ((soldBy.data ?? []) as { tech_name: string }[])[0]?.tech_name ?? null, lines: jobLines(sr.addOns),
    } : null,
    visits: ((visits.data ?? []) as (Omit<JobVisit, 'time_window'> & { raw: Raw })[]).map(v => ({ ...v, est_value: n(v.est_value), time_window: s(v.raw?.timeWindow) })),
    invoice: tk.length ? { total: tk.reduce((t, x) => t + n(x.total), 0), balance: tk.reduce((t, x) => t + n(x.balance), 0) } : null,
  };
}
