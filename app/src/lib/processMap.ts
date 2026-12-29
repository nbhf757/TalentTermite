// Process map (Nathan 2026-12-24): Talent's value stream, drawn like Heartwood's. Two streams, homeowner and real estate,
// each a list of steps with an owner, the software used, live counts and typical waits.
// The numbers come from public.process_map(); the steps, owners and wording live here. Change an owner on the step below.
import { supabase } from './supabase';

type Jobs = { no_date: number; no_date_value: number; booked: number; booked_value: number; owe: number; owe_value: number; owe14: number; owe14_value: number; owe_days: number | null };
type Done = { n: number; days: number | null; days90: number | null };
export type MapData = {
  as_of: string;
  lead: { home_new30: number; home_open30: number; home_n: number; home_none: number; home_book_days: number | null; home_repeat: number; re_new30: number };
  insp: { done90: number; n: number; won: number; no_quote: number; win_days: number | null; quote_days: number | null };
  open: { n: number; value: number; over30: number };
  tools: { app: number; arcsite: number; smarterlaunch: number };
  jobs: { home?: Jobs; re?: Jobs };
  done: { home?: Done; re?: Done };
  wdi: { n: number; sold: number; sold_value: number | null; sold_days: number | null; order_days: number | null; reinspect90: number; re_proposals30: number };
  next: { home_visits: number; re_visits: number; electrician: number; callbacks_booked: number };
  keep: { callbacks30: number; reviews30: number; stars: number | null; material_logs: number };
  agents: { wdis90: number; tagged: number; agents: number; from_repeat: number; new_agents: number };
  sentricon: { first_year: number; ends90: number; past_n: number; past_paid: number; past_free: number };
};

export async function loadProcessMap(): Promise<MapData | null> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.rpc('process_map');
  if (error) throw new Error(error.message);
  return data as MapData | null;
}

export type StreamKey = 'home' | 're';
export type Owner = 'Office' | 'Sales rep' | 'Inspector' | 'Crews' | 'Service manager' | 'Agent reps' | 'Outside vendors' | 'No clear owner';
export const OWNER_COLOR: Record<Owner, string> = {
  'Office': '#3f78c9', 'Sales rep': '#5d8a22', 'Inspector': '#23877a', 'Crews': '#c25a1e', 'Service manager': '#a8701a',
  'Agent reps': '#8d4fc0', 'Outside vendors': '#b93a4d', 'No clear owner': '#69727b',
};
export const PHASES = [
  { name: 'Attract', color: '#ad6d16' }, { name: 'Reach and book', color: '#c4561f' }, { name: 'Inspect and propose', color: '#bf3550' },
  { name: 'Commit', color: '#9a45bd' }, { name: 'Prepare', color: '#5f57d6' }, { name: 'Do the work', color: '#2b7ea6' },
  { name: 'Collect', color: '#2b8573' }, { name: 'Keep', color: '#5f8a1f' },
];

export type Step = {
  id: string; name: string; phase: number; owner: Owner; sw: string[];
  what: string;
  now?: (m: MapData) => string;                 // what is there today
  pile?: (m: MapData) => number;                // how many are waiting to get into this step
  wait?: (m: MapData) => number | null;         // typical days waited before this step
  loss?: (m: MapData) => { n: number; of: number }; // how many stop here
  untracked?: string;                           // nobody records this; what is missing
  how?: string;                                 // how the numbers are measured
  help?: string;                                // what would fix it, or what is already built
  stuck?: boolean;                              // red dashed ring
};
export type Stream = { key: StreamKey; name: string; source: string; sources: string[]; steps: Step[] };

export const money = (n: number) => n >= 999_500 ? `$${(n / 1e6).toFixed(2)}M` : n >= 10_000 ? `$${Math.round(n / 1000)}K` : n >= 1000 ? `$${(n / 1000).toFixed(1)}K` : `$${Math.round(n)}`;
export const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
export const days = (d: number | null | undefined) => d == null ? 'no data yet' : d < 0.5 ? 'same day' : `${Math.round(d)} day${Math.round(d) === 1 ? '' : 's'}`;
const s = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const NO_JOBS: Jobs = { no_date: 0, no_date_value: 0, booked: 0, booked_value: 0, owe: 0, owe_value: 0, owe14: 0, owe14_value: 0, owe_days: null };
const jobs = (m: MapData, k: StreamKey) => m.jobs[k] ?? NO_JOBS;

const PROPOSAL_TOOLS = ['Talent app', 'ArcSite', 'SmarterLaunch'];
const COHORT = 'Counted on leads and visits from 30 to 120 days ago, so each has had time to move.';

export const STREAMS: Record<StreamKey, Stream> = {
  home: {
    key: 'home', name: 'Homeowner jobs', source: 'Homeowners', sources: ['Facebook, Google', 'Website', 'Referrals', 'Past customers'],
    steps: [
      { id: 'source', name: 'Ad or referral', phase: 0, owner: 'Outside vendors', sw: ['Facebook', 'Google Ads', 'Website'],
        what: 'A homeowner sees an ad, finds the website or hears about Talent from someone.',
        now: m => `${s(m.lead.home_new30, 'lead')} in 30 days`, how: 'New FieldRoutes customers added in the last 30 days, without the ones that came from agents.' },
      { id: 'lead', name: 'Lead comes in', phase: 0, owner: 'Office', sw: ['FieldRoutes', 'Podium'],
        what: 'The call, text or form becomes a customer in FieldRoutes.',
        untracked: 'How long a form or ad lead sits before it is added to FieldRoutes.' },
      { id: 'contact', name: 'First contact and follow-up', phase: 1, owner: 'Office', sw: ['Podium', 'FieldRoutes'], stuck: true,
        what: 'Someone calls or texts back, and keeps trying until a visit is booked.',
        pile: m => m.lead.home_open30, now: m => `${s(m.lead.home_open30, 'lead')} from the last 30 days, no visit`, loss: m => ({ n: m.lead.home_none, of: m.lead.home_n }),
        untracked: 'Minutes to first call. Podium does not give us the phone number on incoming calls, and only on some outgoing ones.',
        how: `A lead counts as lost here when FieldRoutes shows no visit and no sale. Some may have been booked without being linked. ${COHORT}`,
        help: 'The call list of unbooked leads is being built separately.' },
      { id: 'booked', name: 'Visit booked', phase: 1, owner: 'Office', sw: ['FieldRoutes', 'Outlook'],
        what: 'The inspection goes on a rep’s route and the homeowner gets a confirmation.',
        now: m => `${s(m.next.home_visits, 'inspection')} on the calendar`, how: 'Service, foundation and second opinion inspections booked from today on.' },
      { id: 'visit', name: 'Inspection', phase: 2, owner: 'Sales rep', sw: ['Talent app', 'ArcSite', 'CompanyCam'],
        what: 'The rep goes under the house, draws it, takes readings and photos.',
        now: m => `${m.insp.done90} done in 90 days`, wait: m => m.lead.home_book_days, how: `The wait is from lead added to the visit day, the middle case. ${COHORT}` },
      { id: 'quote', name: 'Proposal sent', phase: 2, owner: 'Sales rep', sw: PROPOSAL_TOOLS, stuck: true,
        what: 'The rep prices the work and gives or emails the proposal.',
        now: m => `${m.insp.n - m.insp.no_quote} of ${m.insp.n} quoted or sold`, wait: m => m.insp.quote_days, loss: m => ({ n: m.insp.no_quote, of: m.insp.n }),
        how: `Inspections with no proposal on file within 60 days and no sale. ArcSite proposals are matched by address, so a few of these will have one we could not match. ${COHORT}`,
        help: 'Ask reps to mark “no work needed”, so a clean house does not look like a missing proposal.' },
      { id: 'follow', name: 'Proposal follow-up', phase: 2, owner: 'Sales rep', sw: [...PROPOSAL_TOOLS, 'Podium'], stuck: true,
        what: 'The rep stays in touch until the homeowner says yes or no.',
        pile: m => m.open.n, now: m => `${money(m.open.value)} open, ${m.open.over30} over 30 days`,
        how: 'Open proposals in the Talent app, ArcSite and SmarterLaunch. This includes some real estate proposals, because ArcSite does not label them.',
        help: 'Follow-up drafts that a rep sends with one tap are built and waiting for your go.' },
      { id: 'yes', name: 'Customer says yes', phase: 3, owner: 'Sales rep', sw: PROPOSAL_TOOLS,
        what: 'The homeowner signs. Lindsey, John and the rep get the alert.',
        now: m => `${m.insp.won} of ${m.insp.n} inspections sold (${pct(m.insp.won, m.insp.n)}%)`, wait: m => m.insp.win_days,
        how: `Sold means the customer bought anything within 90 days of the inspection. The wait is inspection to sale, the middle case. ${COHORT}` },
      { id: 'deposit', name: 'Deposit or financing', phase: 3, owner: 'No clear owner', sw: ['Regions financing', 'FieldRoutes'],
        what: 'Jobs over $4,000 need at least 25% down, or a financing approval.',
        untracked: 'Which sold jobs are still waiting on a deposit or a financing approval.', help: 'Prep steps on the Board would show this.' },
      { id: 'setup', name: 'Job set up', phase: 4, owner: 'Office', sw: ['FieldRoutes', 'Outlook'],
        what: 'The office turns the signed proposal into a FieldRoutes job.',
        untracked: 'Signed proposals with no FieldRoutes job. A hand check on December 13 found 6, worth $28.7K.',
        help: 'The app can create the job itself when a proposal is signed. That is built and switched off.' },
      { id: 'prep', name: 'Permits and materials', phase: 4, owner: 'No clear owner', sw: ['FieldRoutes', 'Talent app'],
        what: 'Beams and piers need a permit, dehumidifiers need an outlet, and materials need to be in the shop.',
        now: m => `${s(m.next.electrician, 'electrician visit')} booked`, untracked: 'Permits asked for, and whether materials are ready.', help: 'Prep steps on the Board would show this.' },
      { id: 'schedule', name: 'On the schedule', phase: 4, owner: 'Office', sw: ['FieldRoutes', 'Talent app'],
        what: 'The job gets a crew and a date, and the homeowner is told.',
        pile: m => jobs(m, 'home').no_date, now: m => jobs(m, 'home').no_date ? `${s(jobs(m, 'home').no_date, 'sold job')} with no date, ${money(jobs(m, 'home').no_date_value)}` : 'Every sold job has a date',
        how: 'Sold jobs with no visit booked, leaving out customers whose work was done or booked under another job number.' },
      { id: 'work', name: 'Crew does the work', phase: 5, owner: 'Crews', sw: ['FieldRoutes', 'CompanyCam', 'Talent app'],
        what: 'Vanguard, Damage Control or Crawl Force does the job.',
        pile: m => jobs(m, 'home').booked, now: m => `${money(jobs(m, 'home').booked_value)} booked or in progress`, wait: m => m.done.home?.days ?? null,
        how: 'The wait is from sold to finished, the middle case. Nine in ten finish within the longer time shown in the step detail.' },
      { id: 'closeout', name: 'Photos and close-out', phase: 5, owner: 'Crews', sw: ['CompanyCam', 'Talent app'],
        what: 'The crew lead takes finished photos and logs the materials used.',
        now: m => `Materials logged on ${s(m.keep.material_logs, 'job')} so far`, how: 'Jobs with a materials log in the Talent app since it went live December 15.' },
      { id: 'paid', name: 'Balance paid', phase: 6, owner: 'Office', sw: ['FieldRoutes', 'QuickBooks'],
        what: 'The office bills the rest and collects it.',
        pile: m => jobs(m, 'home').owe, now: m => `${money(jobs(m, 'home').owe_value)} owed, ${jobs(m, 'home').owe14} over 14 days`,
        how: 'Finished one-time jobs from the last 45 days that still show a balance in FieldRoutes.' },
      { id: 'review', name: 'Google review', phase: 7, owner: 'Crews', sw: ['Podium', 'Google reviews', 'Talent app'],
        what: 'The crew or tech asks for a review before leaving.',
        now: m => `${s(m.keep.reviews30, 'review')} in 30 days${m.keep.stars ? `, ${m.keep.stars} stars` : ''}`, how: 'Google reviews for both brands, from homeowner, pest and real estate work together.' },
      { id: 'callback', name: 'Callbacks and warranty', phase: 7, owner: 'Service manager', sw: ['FieldRoutes', 'Talent app'],
        what: 'Something needs another visit, and Ian finds out why.',
        now: m => `${s(m.keep.callbacks30, 'callback')} in 30 days, ${m.next.callbacks_booked} booked`, how: 'FieldRoutes reservice visits, both streams together.',
        help: 'Suggested causes run each night. The card on the Service tab is waiting for the next deploy.' },
      { id: 'repeat', name: 'Repeat and referral', phase: 7, owner: 'No clear owner', sw: ['FieldRoutes'],
        what: 'The customer comes back or sends a neighbor.',
        now: m => `${s(m.lead.home_repeat, 'lead')} in 90 days`, how: 'Leads marked Referral or Existing customer in FieldRoutes.' },
    ],
  },
  re: {
    key: 're', name: 'Real estate jobs', source: 'Agents', sources: ['Corry and Jared', 'Repeat agents', 'Offices', 'Closings'],
    steps: [
      { id: 'agent', name: 'Agent knows Talent', phase: 0, owner: 'Agent reps', sw: ['Talent app', 'FieldRoutes'],
        what: 'Corry and Jared bring in new agents and look after the ones who already send work.',
        now: m => `${m.agents.agents} agents in 90 days, ${m.agents.new_agents} new`, how: 'Agents tagged on a termite inspection in the last 90 days. New means none in the year before.' },
      { id: 'order', name: 'Inspection ordered', phase: 1, owner: 'Office', sw: ['FieldRoutes', 'Podium', 'Outlook'],
        what: 'An agent calls, texts or emails for a buyer or a seller.',
        now: m => `${s(m.lead.re_new30, 'home')} in 30 days`, how: 'New FieldRoutes customers whose source is a real estate agent.' },
      { id: 'booked', name: 'Visit booked', phase: 1, owner: 'Office', sw: ['FieldRoutes', 'Outlook'],
        what: 'The inspection goes on an inspector’s route.',
        now: m => `${s(m.next.re_visits, 'inspection')} on the calendar` },
      { id: 'visit', name: 'Termite inspection', phase: 2, owner: 'Inspector', sw: ['FieldRoutes', 'CompanyCam', 'Talent app'],
        what: 'The inspector checks for termites, moisture and wood damage.',
        now: m => `${m.agents.wdis90} done in 90 days`, wait: m => m.wdi.order_days, how: `The wait is from ordered to inspected, the middle case. ${COHORT}` },
      { id: 'report', name: 'Report sent', phase: 2, owner: 'Office', sw: ['Talent app', 'Outlook', 'FieldRoutes'],
        what: 'The inspector writes the report and a CSR sends it to the agent.',
        untracked: 'Hours from the visit to the report reaching the agent.' },
      { id: 'quote', name: 'Repair proposal', phase: 2, owner: 'Inspector', sw: ['FieldRoutes', 'ArcSite', 'CompanyCam'],
        what: 'When something is found, the inspector (Chuck, William or Jared) writes the proposal.',
        now: m => `${s(m.wdi.re_proposals30, 'proposal')} in 30 days`, how: 'Proposal PDFs that inspectors saved to the job folders. ArcSite ones are not in this count.' },
      { id: 'follow', name: 'Agent follow-up', phase: 2, owner: 'No clear owner', sw: ['Outlook', 'Podium'], stuck: true,
        what: 'Someone checks with the agent before the deal moves on without us.',
        untracked: 'Who last spoke to the agent about an open repair proposal, and when.',
        help: 'Name one person. The open proposal email to John and Lindsey every other Monday is the only reminder on file.' },
      { id: 'yes', name: 'Repairs approved', phase: 3, owner: 'Inspector', sw: ['FieldRoutes', 'Talent app', 'Authentisign'],
        what: 'The buyer or seller agrees to the work, often inside the sale contract.',
        now: m => `${m.wdi.sold} of ${m.wdi.n} homes bought work (${pct(m.wdi.sold, m.wdi.n)}%)`, wait: m => m.wdi.sold_days,
        how: `Repairs, treatment or Sentricon sold within 90 days of the inspection. The wait is inspection to sale, the middle case. ${COHORT}` },
      { id: 'closing', name: 'Closing date known', phase: 4, owner: 'No clear owner', sw: ['Outlook'],
        what: 'The work has to be done before closing, and the bill is usually paid there.',
        untracked: 'The closing date. It is not a field on the job, so nobody can sort by it.', help: 'Closing date would be one of the prep steps on the Board.' },
      { id: 'schedule', name: 'On the schedule', phase: 4, owner: 'Office', sw: ['FieldRoutes', 'Talent app'],
        what: 'The repair gets a crew and a date ahead of closing.',
        pile: m => jobs(m, 're').no_date, now: m => jobs(m, 're').no_date ? `${s(jobs(m, 're').no_date, 'sold job')} with no date, ${money(jobs(m, 're').no_date_value)}` : 'Every sold job has a date' },
      { id: 'work', name: 'Crew does the work', phase: 5, owner: 'Crews', sw: ['FieldRoutes', 'CompanyCam', 'Talent app'],
        what: 'Repairs, treatment or a Sentricon install.',
        pile: m => jobs(m, 're').booked, now: m => `${money(jobs(m, 're').booked_value)} booked or in progress`, wait: m => m.done.re?.days ?? null, how: 'The wait is from sold to finished, the middle case.' },
      { id: 'clear', name: 'Re-inspection', phase: 5, owner: 'Inspector', sw: ['FieldRoutes', 'Outlook'],
        what: 'The inspector confirms the fix, and the office sends the clear report for closing.',
        now: m => `${m.wdi.reinspect90} done in 90 days` },
      { id: 'paid', name: 'Paid at closing', phase: 6, owner: 'Office', sw: ['FieldRoutes', 'QuickBooks'], stuck: true,
        what: 'The closing company pays from the sale. Somebody has to notice when it does not.',
        pile: m => jobs(m, 're').owe, now: m => `${money(jobs(m, 're').owe_value)} owed, ${jobs(m, 're').owe14} over 14 days`,
        how: 'Finished real estate jobs from the last 45 days that still show a balance in FieldRoutes. Some are only waiting for a closing that has not happened.',
        help: 'With the closing date on the job, the late ones would stand out.' },
      { id: 'buyer', name: 'Buyer keeps Sentricon', phase: 7, owner: 'No clear owner', sw: ['FieldRoutes'], stuck: true,
        what: 'The seller paid for the install and the buyer gets the first year free. After that the buyer has to sign up.',
        pile: m => m.sentricon.ends90, now: m => `${s(m.sentricon.ends90, 'free year')} ${m.sentricon.ends90 === 1 ? 'ends' : 'end'} in 90 days`,
        loss: m => ({ n: m.sentricon.past_n - m.sentricon.past_paid, of: m.sentricon.past_n }),
        how: 'Homes with “Sentricon Monitoring - RE” in FieldRoutes. Past homes started one to two years ago, and paid means an active regular Sentricon Monitoring plan on the same customer. If the office renews them another way, this count is too harsh.',
        help: 'The new buyer video, plus a call or text about 60 days before the free year ends.' },
      { id: 'again', name: 'Agent sends another', phase: 7, owner: 'Agent reps', sw: ['Talent app', 'FieldRoutes'],
        what: 'A good closing brings the next one.',
        now: m => `${pct(m.agents.from_repeat, m.agents.tagged)}% of inspections are from repeat agents`, how: 'Inspections in the last 90 days with an agent tagged, where that agent sent one in the year before.' },
    ],
  },
};

/** Software a step uses, today or once ArcSite and SmarterLaunch are switched off. */
export function software(step: Step, future: boolean): string[] {
  if (!future) return step.sw;
  return [...new Set(step.sw.map(x => (x === 'ArcSite' || x === 'SmarterLaunch' ? 'Talent app' : x)))];
}

export type Finding = { step: string; big: string; text: string };
/** The three places each stream loses the most, with today's numbers. */
export function findings(k: StreamKey, m: MapData): Finding[] {
  if (k === 'home') return [
    { step: 'contact', big: `${pct(m.lead.home_none, m.lead.home_n)}%`, text: `of homeowner leads show no visit and no sale (${m.lead.home_none} of ${m.lead.home_n}).` },
    { step: 'quote', big: `${pct(m.insp.no_quote, m.insp.n)}%`, text: `of inspections have no proposal on file and no sale (${m.insp.no_quote} of ${m.insp.n}). Some may be clean houses.` },
    { step: 'follow', big: money(m.open.value), text: `is sitting in ${m.open.n} open proposals, and ${m.open.over30} of them are over 30 days old.` },
  ];
  const r = jobs(m, 're');
  return [
    { step: 'buyer', big: `${m.sentricon.past_paid} of ${m.sentricon.past_n}`, text: `homes whose free Sentricon year is over have a paid plan in FieldRoutes. ${m.sentricon.ends90} more free years end in the next 90 days.` },
    { step: 'follow', big: 'Nobody', text: `clearly owns follow-up with the agent on repair proposals. ${pct(m.wdi.sold, m.wdi.n)}% of inspected homes bought work.` },
    { step: 'paid', big: money(r.owe_value), text: `is owed on ${s(r.owe, 'finished job')}, and ${r.owe14} have been done more than 14 days (${money(r.owe14_value)}).` },
  ];
}

/** Typical days from start to finished work, adding the middle wait of each part. */
export function typicalDays(k: StreamKey, m: MapData): number {
  const parts = STREAMS[k].steps.map(x => x.wait?.(m) ?? 0);
  return Math.round(parts.reduce((a, b) => a + b, 0));
}

/** Break a label into lines of about n letters, never splitting a word. */
export function wrap(text: string, n: number): string[] {
  const out: string[] = [];
  for (const w of text.split(' ')) {
    const last = out[out.length - 1];
    if (last !== undefined && `${last} ${w}`.length <= n) out[out.length - 1] = `${last} ${w}`; else out.push(w);
  }
  return out;
}

export type Pt = { x: number; y: number };
export type Placed = Pt & { name: string; steps: number[] };

// Traditional layout sizes
export const T = { left: 196, pitch: 222, box: 156, boxH: 88, boxY: 262, rowY: 360, ladderY: 538 };
export const stepX = (i: number) => T.left + i * T.pitch;

/** Software boxes above the line: each near the middle of the steps that use it, on the first of three rows with room. */
export function placeSoftware(steps: Step[], future: boolean): Placed[] {
  const by = new Map<string, number[]>();
  steps.forEach((st, i) => software(st, future).forEach(n => by.set(n, [...(by.get(n) ?? []), i])));
  const w = 144, rows: number[][] = [[], [], []], max = stepX(steps.length - 1) + T.box - w;
  return [...by].map(([name, ix]) => ({ name, steps: ix, want: stepX(0) + (T.pitch * ix.reduce((a, b) => a + b, 0)) / ix.length + (T.box - w) / 2 }))
    .sort((a, b) => a.want - b.want)
    .map(({ name, steps: ix, want }) => {
      let best = { row: 0, x: want, off: Infinity };
      rows.forEach((used, row) => {
        for (const x of [want, ...used.flatMap(u => [u + w + 14, u - w - 14])]) {
          if (x < T.left || x > max || used.some(u => Math.abs(u - x) < w + 13)) continue;
          if (Math.abs(x - want) < best.off) best = { row, x, off: Math.abs(x - want) };
        }
      });
      rows[best.row].push(best.x);
      return { name, steps: ix, x: best.x, y: 44 + best.row * 48 };
    });
}

// Circular layout sizes
export const C = { w: 1320, h: 860, cx: 660, cy: 430, rx: 400, ry: 306 };
export const ringAngle = (i: number, n: number) => Math.PI + ((i + 0.5) / n) * Math.PI * 2;
export const ringPoint = (a: number, f = 1): Pt => ({ x: C.cx + C.rx * f * Math.cos(a), y: C.cy + C.ry * f * Math.sin(a) });

/** Software dots inside the ring: pulled toward the steps that use them, then pushed apart so labels do not touch. */
export function ringSoftware(steps: Step[], future: boolean): Placed[] {
  const by = new Map<string, number[]>();
  steps.forEach((st, i) => software(st, future).forEach(n => by.set(n, [...(by.get(n) ?? []), i])));
  const dots = [...by].map(([name, ix]) => {
    const ps = ix.map(i => ringPoint(ringAngle(i, steps.length), 0.62));
    return { name, steps: ix, x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
  });
  for (let r = 0; r < 200; r++) for (const a of dots) for (const b of dots) {
    if (a === b) continue;
    const dx = a.x - b.x || 0.5, dy = a.y - b.y || 0.5;
    if (Math.abs(dx) < 118 && Math.abs(dy) < 50) {
      if (118 - Math.abs(dx) < (50 - Math.abs(dy)) * 2) { a.x += Math.sign(dx) * 2; b.x -= Math.sign(dx) * 2; } else { a.y += Math.sign(dy); b.y -= Math.sign(dy); }
    }
    for (const d of [a, b]) {
      const k = Math.hypot((d.x - C.cx) / C.rx, (d.y - C.cy) / C.ry);
      if (k > 0.72) { d.x = C.cx + ((d.x - C.cx) * 0.72) / k; d.y = C.cy + ((d.y - C.cy) * 0.72) / k; }
    }
  }
  return dots;
}
