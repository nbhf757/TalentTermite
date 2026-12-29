// Proposal wording. The contract items Virginia requires are in contract.ts and TERMS below.
export const COMPANY = {
  legal: 'Talent Termite LLC',
  address: '515 Central Drive, Suite 101, Virginia Beach, VA 23454',
  // DPOR wants the number, class and specialties on the contract; checked on DPOR License Lookup 2026-12-29 (expires 2027-11-30).
  license: 'VA Contractor #2705180370, Class A (HIC, RBC) | Pesticide Business #14899',
  phone: '(757) 530-4060',
  email: 'office@talenttermite.com',
};

export const INTRO =
  'Thank you for letting us inspect your home. Our free full-service inspection is a comprehensive 27-point checklist ' +
  'covering your crawlspace and foundation, attic, interior, and exterior. Below are the findings and the work we recommend.';

/** Interest wording from Talent's signed proposals (Nathan 2026-12-15). */
/** Same-day cancellation fee (Lindsey's feedback, Nathan approved 2026-12-18). */
export const CANCELLATION_NOTICE = 'Cancelling scheduled work on the day it is scheduled carries a $250 cancellation fee.';
export const INTEREST_NOTICE = 'Talent Termite LLC reserves the right to charge interest at the rate of 1.5% per month (18% annually) on any outstanding balance beginning 45 days after completion of the work.';
/** Notices under the warranty. closing = real estate repairs paid at closing, with no down payment (Nathan 2026-12-15). */
export const notices = (closing = false) => [
  'If financing through Regions Bank, application approval is required before we can schedule the work.',
  closing ? 'Payment is due at closing. No down payment is required.'
    : 'All jobs over $4,000 require a 25% down payment before starting the work, unless the whole job is financed.',
  CANCELLATION_NOTICE,
  INTEREST_NOTICE,
];
export const NOTICES = notices(false);

export const WARRANTY = {
  workmanship: '1-year workmanship warranty on all work performed.',
  aprilaire: 'Aprilaire dehumidifiers include a 5-year manufacturer warranty.',
};

export const FINANCING = {
  sameAsCash: 'Regions Bank: 9 months same as cash (loan code D4377)',
  fiveYear: 'Regions Bank: 9.99% APR 5-year loan (loan code DEL2674)',
  note: 'No penalty for early payoff. Subject to credit approval.',
  apply: 'Scan a code below with your phone camera to prequalify with Regions Bank. Work is scheduled after approval.',
};

/** Terms on every proposal. What 18VAC50-22-260 B 9 requires comes first; the letters are its items. */
export const TERMS = [
  { // i
    title: 'Contractor',
    text:
      'Talent Termite LLC, doing business as Talent Pest Control and Talent Foundation Solutions, 515 Central Drive, Suite 101, ' +
      'Virginia Beach, VA 23454. Virginia contractor license number 2705180370, Class A, with the Home Improvement (HIC) and ' +
      'Residential Building (RBC) specialties.',
  },
  { // b, c, d
    title: 'Work, materials and price',
    text:
      'The work and materials you asked for are the items listed under Recommended Solutions. The total cost, the down payment ' +
      'and when the balance is due are shown under the total. There are no other progress payments. Any ongoing service you choose is billed as shown.',
  },
  { // e
    title: 'Events beyond our control',
    text:
      'Some things can delay the work that we cannot control, such as bad weather, flooding, acts of God, supplier or material ' +
      'shortages, permit or inspection delays, utility locating, illness, or not being able to get into the work area. Delays ' +
      'caused by such events do not constitute abandonment of the job, and they are not included in calculating timeframes for ' +
      'payment or performance. We will tell you about a delay and give you a new date.',
  },
  { // f
    title: 'Permits, inspections and zoning',
    text: 'Talent will comply with all local requirements for building permits, inspections, and zoning.',
  },
  { // g
    title: 'Your right to cancel',
    text:
      'You may cancel this agreement for any reason, without penalty, until midnight of the third business day after you sign it. ' +
      'Send or deliver a written notice to Talent at the address above; the attached Notice of Cancellation can be used. Any payment ' +
      'you made will be returned within 10 days. The $250 same-day cancellation fee does not apply to a cancellation in this period.',
  },
  { // g, both parties. Notice and cure: Lindsey's feedback, Nathan approved 2026-12-18.
    title: 'Termination for cause',
    text:
      'After that period, either party may end this agreement for cause only after giving the other written notice of the problem and ' +
      '10 days to correct it. If the problem is corrected within that time, the agreement continues.',
  },
  { // j
    title: 'Changes',
    text:
      'Any modification to this contract that changes the cost, materials, work to be performed, or estimated completion date ' +
      'must be in writing and signed by all parties.',
  },
  {
    title: 'Hidden conditions and further work',
    text:
      'This proposal is based on a visual inspection of areas that were reasonably accessible on the inspection date. ' +
      'Conditions hidden behind walls, under floors or insulation, below grade, or otherwise out of view (including ' +
      'additional wood damage, moisture, or pest activity) may be found once work begins. If they are, we will stop and ' +
      'explain what we found, and any additional work will be quoted separately and done only under a written change signed by both of us.',
  },
  {
    title: 'Cracking',
    text:
      'Homes settle and materials expand and contract with moisture and temperature. Some cracking in drywall, plaster, ' +
      'masonry, tile, or concrete can occur during or after foundation, structural, or moisture work, and existing cracks ' +
      'may become more visible. Talent is not responsible for cosmetic cracking or for repairing finishes, and repair of ' +
      'such cracking is not included in this proposal unless listed above.',
  },
  { // k
    title: 'Virginia Contractor Transaction Recovery Fund',
    text:
      'The Virginia Contractor Transaction Recovery Fund provides relief to eligible consumers who have lost money through the improper or ' +
      'dishonest conduct of a licensed residential contractor. For claim information, contact the Board for Contractors: Recovery Fund Office, DPOR, ' +
      '9960 Mayland Drive, Suite 400, Richmond, VA 23233, (804) 367-1559, RecoveryFund@dpor.virginia.gov.',
  },
  {
    title: 'Agreement',
    text: 'Signing below accepts this proposal and makes it a written contract with Talent for the work and prices shown.',
  },
];

// Shown only when the plan includes a dehumidifier or encapsulation (Nathan 2026-11-23).
export const DRYING_WOOD_TERM = {
  title: 'Drying of previously wet wood',
  text:
    'Wood that has been soaked by crawl space moisture for years is often already damaged. Once the dehumidifier ' +
    'dries the crawl space, that wood can crack or "dry rot." This is a natural result of the existing damage, not of ' +
    'our work, and is not covered by the warranty. Affected wood needs to be replaced; we will point out any we see.',
};
