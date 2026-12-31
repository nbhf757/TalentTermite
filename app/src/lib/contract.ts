// Virginia contract requirements on every proposal (Nathan 2026-12-29).
//   DPOR Board for Contractors, 18VAC50-22-260 B 8 to 11: what a residential contract must say.
//   16 CFR 429 and Va. Code 59.1-21.1 on: the 3 business day right to cancel a sale signed at the home.
// supabase/functions/submit-proposal/contract.ts is an exact copy of this file (contract.test.ts checks); change both.

/** On doc.contract. A proposal saved before these terms has none, and signs the way it always did. */
export type Contract = { v: string; startWeeks: number; workDays: number; ack?: { statement: string; cancel: string } };
export const CONTRACT_VERSION = '2027-01';
export const DEFAULT_TIMELINE = { startWeeks: 3, workDays: 3 };

/** The state's sheet, unaltered, in app/public. The server attaches it to every PDF and checks it is this exact file. */
export const STATEMENT = {
  file: 'dpor-consumer-protections.pdf', pages: ['dpor-consumer-protections-1.png', 'dpor-consumer-protections-2.png'],
  sha256: '243937bc89a3a03c18d68e36c83d146338a0689b0e1401e0817e65798e58fbc4',
  source: 'https://ris.dls.virginia.gov/uploads/18VAC50/forms/Contractor%20Statement%20of%20Consumer%20Protections-20250609100802.pdf',
};

export const RIGHT_TO_CANCEL = {
  title: "BUYER'S RIGHT TO CANCEL",
  text: 'You, the buyer, may cancel this transaction at any time prior to midnight of the third business day after the date of this transaction. ' +
    'See the attached notice of cancellation form for an explanation of this right.',
};
export const ACK = {
  statement: 'I have been provided with and have read the Virginia Department of Professional and Occupational Regulation (DPOR) Statement of Consumer Protections, ' +
    'which explains the protection available to consumers through the Board for Contractors.',
  cancel: 'I have been told about my right to cancel within three business days, and I am receiving two copies of the Notice of Cancellation.',
};

// ---------- dates (all in Eastern time, held as UTC midnight so no device's time zone can move them) ----------
const DAY = 86400000;
const easternDay = (at: Date) => {
  const [y, m, d] = at.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const longDate = (d: Date) => d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });

/** Federal holidays on the weekday they are observed. */
function isHoliday(d: Date): boolean {
  const m = d.getUTCMonth() + 1, day = d.getUTCDate(), wd = d.getUTCDay(), nth = Math.ceil(day / 7);
  if (wd === 1 && ((m === 1 && nth === 3) || (m === 2 && nth === 3) || (m === 9 && nth === 1) || (m === 10 && nth === 2) || (m === 5 && day >= 25))) return true;
  if (wd === 4 && m === 11 && nth === 4) return true;
  const fixed = (x: Date) => ['1-1', '6-19', '7-4', '11-11', '12-25'].includes(`${x.getUTCMonth() + 1}-${x.getUTCDate()}`);
  return fixed(d) || (wd === 5 && fixed(new Date(+d + DAY))) || (wd === 1 && fixed(new Date(+d - DAY)));
}
export const isWorkday = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !isHoliday(d);

/** n workdays after d. Saturdays are skipped too, so the customer never gets less time than either law gives. */
function addWorkdays(d: Date, n: number): Date {
  let x = d;
  for (let left = n; left > 0;) { x = new Date(+x + DAY); if (isWorkday(x)) left--; }
  return x;
}
export const cancelBy = (signedAt: Date) => longDate(addWorkdays(easternDay(signedAt), 3));
export const signedDay = (signedAt: Date) => longDate(easternDay(signedAt));

const whole = (n: unknown, lo: number, hi: number, dflt: number) => Number.isFinite(Number(n)) && Number(n) > 0 ? Math.min(hi, Math.max(lo, Math.round(Number(n)))) : dflt;
export const cleanTimeline = (t?: { startWeeks?: unknown; workDays?: unknown } | null) => ({
  startWeeks: whole(t?.startWeeks, 1, 26, DEFAULT_TIMELINE.startWeeks), workDays: whole(t?.workDays, 1, 60, DEFAULT_TIMELINE.workDays),
});

/** Start and estimated completion, counted from the day it is signed. */
export function workDates(signedAt: Date, t: { startWeeks: number; workDays: number }) {
  let start = new Date(+easternDay(signedAt) + t.startWeeks * 7 * DAY);
  while (!isWorkday(start)) start = new Date(+start + DAY);
  return { start: longDate(start), done: longDate(t.workDays > 1 ? addWorkdays(start, t.workDays - 1) : start) };
}
const SCHEDULE_TITLE = 'Start and completion dates';
export function scheduleText(signedAt: Date, t: { startWeeks: number; workDays: number }, signed: boolean) {
  const { start, done } = workDates(signedAt, t);
  return `${signed ? '' : 'If signed today: '}Work is to begin on or about ${start}. The estimated completion date is ${done}. ` +
    `${signed ? '' : 'Both dates are set from the day you sign. '}Our office will contact you to confirm the day we arrive.`;
}

type AnyBlock = { kind: string; text: string; tag?: string };
/** Sets the schedule line for the day it is viewed or signed. The email link can be signed weeks after it was sent. */
export function stampSchedule<T extends AnyBlock>(blocks: T[], c: Contract, at: Date, signed: boolean): T[] {
  return blocks.map(b => b.tag === 'schedule' ? { ...b, text: `${SCHEDULE_TITLE}. ${scheduleText(at, cleanTimeline(c), signed)}` } : b);
}
export const scheduleTerm = (at: Date, t: { startWeeks: number; workDays: number }, signed: boolean) =>
  ({ title: SCHEDULE_TITLE, text: scheduleText(at, t, signed), tag: 'schedule' as const });

/** The Notice of Cancellation (16 CFR 429.1(b)). Blank dates on a copy nobody has signed yet. */
export function noticeOfCancellation(seller: string, address: string, signedAt: Date | null): string[] {
  const by = signedAt ? cancelBy(signedAt) : '____________________';
  return [
    `Date of transaction: ${signedAt ? signedDay(signedAt) : '____________________'}`,
    'You may CANCEL this transaction, without any Penalty or Obligation, within THREE BUSINESS DAYS from the above date.',
    'If you cancel, any property traded in, any payments made by you under the contract or sale, and any negotiable instrument executed by you will be returned ' +
      'within TEN BUSINESS DAYS following receipt by the seller of your cancellation notice, and any security interest arising out of the transaction will be cancelled.',
    'If you cancel, you must make available to the seller at your residence, in substantially as good condition as when received, any goods delivered to you under ' +
      "this contract or sale, or you may, if you wish, comply with the instructions of the seller regarding the return shipment of the goods at the seller's expense and risk.",
    'If you do make the goods available to the seller and the seller does not pick them up within 20 days of the date of your Notice of Cancellation, you may retain or ' +
      'dispose of the goods without any further obligation. If you fail to make the goods available to the seller, or if you agree to return the goods to the seller and ' +
      'fail to do so, then you remain liable for performance of all obligations under the contract.',
    `To cancel this transaction, mail or deliver a signed and dated copy of this Cancellation Notice or any other written notice, or send a telegram, to ${seller}, ` +
      `at ${address}, NOT LATER THAN MIDNIGHT OF ${by}.`,
    'I HEREBY CANCEL THIS TRANSACTION.',
  ];
}
