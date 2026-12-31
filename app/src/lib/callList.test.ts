import { describe, expect, it } from 'vitest';
import { aiNote, alsoWorking, autoText, bestHand, compare, matches, otherText, owed, quickDates, waitWhy, whyOpen, type BigJob, type Card, type PoolCustomer, type RepStat } from './callList';

const h = (s: string): Card[] => s.split(' ').map(x => [{ J: 11, Q: 12, K: 13, A: 14 }[x.slice(0, -1)] ?? Number(x.slice(0, -1)), 'shcd'.indexOf(x.slice(-1))]);
const rep = (r: string, x: Partial<RepStat> = {}): RepStat => ({ rep: r, done: 0, talks: 0, due: 5, checking: 0, needs_date: 0, cells: 0, open: 9, old: 0, points: 0, podium_talks: 0, last_week: 10, cards: [], drawn: [], ...x });

describe('poker hands', () => {
  it.each([['9s Kh 9d', 'Pair'], ['As 4d', 'High card'], ['2s 3h 4d 5c As', 'Straight'], ['10c 5s 10d 5h', 'Two pair'], ['2h 7h 9h Jh Kh 3s', 'Flush'],
    ['8s 8h 8d Kc Ks 2d', 'Full house'], ['8s 8h 8d 8c 2d', 'Four of a kind'], ['5s 6s 7s 8s 9s Ad', 'Straight flush'], ['7s 7h 7d', 'Three of a kind']])('%s is %s', (s, name) => expect(bestHand(h(s)).name).toBe(name));
  it('breaks ties on the higher cards, and an ace-low straight is the lowest', () => {
    expect(compare(bestHand(h('Ks Kh 2d')).score, bestHand(h('Qs Qh Ad')).score)).toBeGreaterThan(0);
    expect(compare(bestHand(h('2s 3h 4d 5c 6s')).score, bestHand(h('As 2h 3d 4c 5s')).score)).toBeGreaterThan(0);
  });
  it('marks only the cards that make the hand', () => expect(bestHand(h('9s Kh 9d 6s 2d')).used).toHaveLength(2));
});
describe('weekly matches', () => {
  const five = ['A', 'B', 'C', 'D', 'E'].map(x => rep(x));
  it('everyone plays once a week, one against the house', () => {
    const m = matches(five, '2027-01-05');
    expect(m).toHaveLength(3);
    expect(m.filter(x => !x.b)).toHaveLength(1);
    expect(new Set(m.flatMap(x => [x.a.rep, x.b?.rep ?? '-'])).size).toBe(6);
    expect(m[0].house).toBe(10);
  });
  it('same pairs Monday to Sunday, new on Monday, all 10 pairs met in 5 weeks', () => {
    const ids = (d: string) => matches(five, d).map(x => [x.a.rep, x.b?.rep ?? '-'].sort().join()).sort().join(' ');
    expect(ids('2027-01-04')).toBe(ids('2027-01-10'));
    expect(ids('2027-01-10')).not.toBe(ids('2027-01-11'));
    const seen = new Set(['04', '11', '18', '25'].map(d => `2027-01-${d}`).concat('2027-02-01').flatMap(d => ids(d).split(' ')).filter(x => !x.includes('-')));
    expect(seen.size).toBe(10);
  });
});
describe('cards earned', () => {
  it('a full list or nothing left to call earns one; two Podium talks another; each once', () => {
    expect(owed(rep('A', { done: 7 }), 8)).toEqual([]);
    expect(owed(rep('A', { done: 8, podium_talks: 2 }), 8)).toEqual(['list', 'talks']);
    expect(owed(rep('A', { done: 2, due: 0, drawn: ['list'], podium_talks: 1 }), 8)).toEqual([]);
    expect(owed(rep('A', { due: 0 }), 8)).toEqual([]);
    expect(owed(rep('A', { done: 2, due: 0, checking: 1 }), 8)).toEqual([]);
    expect(owed(rep('A', { done: 8, needs_date: 1 }), 8)).toEqual([]);
  });
});
describe('quick follow-up dates', () => {
  it('weekends move to Monday, without repeats', () => {
    expect(quickDates('2027-01-05').map(x => x.day)).toEqual(['2027-01-06', '2027-01-07', '2027-01-12']);
    expect(quickDates('2027-01-08').map(x => x.day)).toEqual(['2027-01-11', '2027-01-15']);
  });
});
describe('why a customer is open to every rep', () => {
  const rules = { wait_days: 7, hold_days: 3, max_uncalled: 3, times: 2, open_idle_days: 30, missed_days: 7, own_days: 60 };
  const c = (x: Partial<PoolCustomer>) => ({ rep: 'Ty', lost_on: null, lost_reason: null, due: null, ...x }) as PoolCustomer;
  it.each([[{ kind: 'lost', lost_on: '2026-12-20', lost_reason: 'Price' }, 'Ty marked it lost Dec 20: Price'], [{ kind: 'idle' }, 'No call from Ty in 30 days'],
    [{ kind: 'missed', due: '2026-12-10' }, 'Ty missed the follow-up date, Dec 10'], [{ kind: 'old' }, 'Ty’s proposal']] as [Partial<PoolCustomer>, string][])('%j', (x, t) => expect(whyOpen(c(x), rules)).toBe(t));
});
describe('who else is on an older job', () => {
  const c = (x: Partial<PoolCustomer>) => x as PoolCustomer;
  it('names Corry, the last caller and Talent AI', () => {
    expect(alsoWorking(c({}), '2026-12-31')).toBeNull();
    expect(alsoWorking(c({ big: true, ai_busy: true, other_who: 'Corry Scott', other_at: '2026-12-29T15:00:00Z', other_kind: 'call' }), '2026-12-31'))
      .toBe('Corry calls this one too. Corry Scott called them on Dec 29. Talent AI is texting them now.');
  });
});
describe('last automatic text', () => {
  const at = '2026-12-29T14:00:00Z';
  it('says when, who and how often', () => {
    expect(autoText({ auto_at: null, auto_who: null, auto_month: 0 }, '2026-12-30')).toBeNull();
    expect(autoText({ auto_at: at, auto_who: 'Automatic', auto_month: 1 }, '2026-12-30')).toBe('Last automatic text: Dec 29.');
    expect(autoText({ auto_at: at, auto_who: 'Talent AI', auto_month: 3 }, '2026-12-29')).toBe('Last automatic text: today from Talent AI. 3 in the last 30 days.');
  });
});

describe('two callers and Talent AI', () => {
  const big = (x: Partial<BigJob>) => ({ visit_day: null, callback_on: null, last_at: null, last_who: null, last_kind: null, ...x }) as BigJob, on = '2026-12-30';
  it('tells Corry to wait after a rep called, then not', () => {
    expect(waitWhy(big({ last_at: '2026-12-29T18:00:00Z', last_who: 'Ty', last_kind: 'call' }), on, 2)).toBe('Ty called on Dec 29. Give them a few days');
    expect(waitWhy(big({ last_at: '2026-12-28T18:00:00Z', last_who: 'Ty', last_kind: 'call' }), on, 2)).toBeNull();
    expect(waitWhy(big({ callback_on: '2027-01-05' }), on, 2)).toBe('Asked for a call Jan 5');
    expect(waitWhy(big({}), on, 2)).toBeNull();
  });
  it('names the other caller', () => {
    expect(otherText({ other_who: 'Corry Scott', other_at: '2026-12-29T18:00:00Z', other_kind: 'call' }, on)).toBe('Corry Scott called them on Dec 29.');
    expect(otherText({ other_who: null, other_at: null, other_kind: null }, on)).toBeNull();
  });
  it('suggests the text that stops Talent AI when that is on, and never after STOP', () => {
    const c = { ai_busy: true, ai_reply: false, stop_texts: false };
    expect(aiNote(c, false)).not.toContain('After the call');
    expect(aiNote(c, true)).toContain('That stops Talent AI');
    expect(aiNote({ ...c, stop_texts: true }, true)).not.toContain('After the call');
    expect(aiNote({ ...c, ai_busy: false }, true)).toBeNull();
  });
});
