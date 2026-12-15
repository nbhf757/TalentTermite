import { describe, expect, it } from 'vitest';
import { emptyWdi, priceShown, wdiProblems, type Wdi } from './wdi';
import { buildWdiSubmission, matchesWdi, reviseDraft, type SavedWdi } from './wdiSubmit';
import { emptyCustomer } from '../screens/CustomerScreen';
import type { PriceBook } from './priceBook';

const book: PriceBook = { items: [], source: 'cache', loadedAt: null };
const totals = { perimeterLf: 0, interiorSf: 0, atticSf: 0, exteriorLf: 0 };
const work = { lines: [], discountPct: 0, approver: '', down: {} } as never;
const customer = { ...emptyCustomer(), first_name: 'Pat', last_name: 'Lee', address: '123 Oak Ridge Rd', city: 'Norfolk' };
const filled = (): Wdi => {
  const w = emptyWdi();
  return {
    ...w, on: true, kind: 'buyer', orderedBy: 'buyer', license: '179608', sig: 'data:image/png;base64,AAAA', clientRef: 'old-ref',
    agent: { name: 'Ann Agent', email: 'ann@realty.com', phone: '' },
    npma: { ...w.npma, visible: false, noAction: { on: true, text: '' } },
    moisture: { ...w.moisture, fungi: false, excessive: false, damaged: false, obstructed: false },
  };
};
const saved = (over: Partial<SavedWdi> = {}): SavedWdi => ({
  id: 'w1', number: 42, kind: 'buyer', inspector_name: 'William Rodriguez', inspector_license: '179608', inspected_on: '2026-12-01',
  agent_name: 'Ann Agent', revision: 0, revised_at: null, created_at: '2026-12-01T15:00:00Z',
  app_draft: buildWdiSubmission({ wdi: filled(), customer, answers: {}, comments: '', book, totals, work, inspector: 'William Rodriguez' }).app_draft,
  customers: { first_name: 'Pat', last_name: 'Lee', address: '123 Oak Ridge Rd', city: 'Norfolk' }, ...over,
});

describe('office corrects and re-issues a saved WDI', () => {
  it('reopens with everything filled in, no signature, and the original inspector kept', () => {
    const d = reviseDraft(saved({ revision: 1 }))!;
    expect(d.customer.address).toBe('123 Oak Ridge Rd');
    expect(d.wdi.npma.visible).toBe(false);
    expect(d.wdi.sig).toBeNull();
    expect(d.wdi.clientRef).toBeUndefined();
    expect(d.wdi.revise).toMatchObject({ id: 'w1', number: 42, inspector: 'William Rodriguez', license: '179608', inspectedOn: '2026-12-01', revision: 2, reason: '' });
  });

  it('needs a reason instead of a signature', () => {
    const d = reviseDraft(saved())!;
    expect(wdiProblems(d.wdi, d.customer)).toEqual(['Say what was corrected.']);
    expect(wdiProblems({ ...d.wdi, revise: { ...d.wdi.revise!, reason: 'Wrong street number' } }, d.customer)).toEqual([]);
  });

  it('sends the original date and license, no signature, and the WDI to revise', () => {
    const d = reviseDraft(saved())!;
    const w = { ...d.wdi, clientRef: 'new-ref', license: 'typed-by-office', revise: { ...d.wdi.revise!, reason: ' Wrong street number ' } };
    const p = buildWdiSubmission({ wdi: w, customer: d.customer, answers: {}, comments: '', book, totals, work, inspector: 'William Rodriguez' }, new Date('2026-12-05T15:00:00Z'));
    expect(p).toMatchObject({ client_ref: 'new-ref', inspected_on: '2026-12-01', inspector_license: '179608', signature: null, revise_of: 'w1', revise_reason: 'Wrong street number' });
    expect((p.app_draft.wdi as Wdi).revise).toBeUndefined();
  });

  it('no saved app copy, nothing to reopen; search by address, agent or number', () => {
    expect(reviseDraft(saved({ app_draft: null }))).toBeNull();
    expect(matchesWdi(saved(), 'oak ridge')).toBe(true);
    expect(matchesWdi(saved(), 'ann')).toBe(true);
    expect(matchesWdi(saved(), '42')).toBe(true);
    expect(matchesWdi(saved(), 'elm')).toBe(false);
  });
});

describe('show price on the pre-listing report (Nathan 2026-12-11)', () => {
  it('shows must-fix prices and hides optional ones unless the inspector ticks them', () => {
    expect(priceShown('a', 'must', undefined)).toBe(true);
    expect(priceShown('a', 'borderline', undefined)).toBe(false);
    expect(priceShown('a', 'home', {})).toBe(false);
    expect(priceShown('a', 'home', { a: true })).toBe(true);
    // Nathan 2026-12-15: must-fix always priced, borderline never.
    expect(priceShown('a', 'must', { a: false })).toBe(true);
    expect(priceShown('a', 'borderline', { a: true })).toBe(false);
  });
  it('sends no price sections when nothing is priced', () => {
    const p = buildWdiSubmission({ wdi: { ...filled(), kind: 'prelisting' }, customer, answers: {}, comments: '', book, totals, work, inspector: 'W' });
    expect(p.price_sections).toEqual([]);
  });
});
