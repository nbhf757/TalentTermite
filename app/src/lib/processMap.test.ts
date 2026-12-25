import { describe, expect, it } from 'vitest';
import { C, days, findings, money, pct, placeSoftware, ringSoftware, software, stepX, STREAMS, T, typicalDays, wrap, type MapData, type StreamKey } from './processMap';

const jobs = { no_date: 4, no_date_value: 4087, booked: 15, booked_value: 77038, owe: 20, owe_value: 56483, owe14: 6, owe14_value: 17542, owe_days: 7.5 };
const m: MapData = {
  as_of: '2026-12-24T23:12:07Z',
  lead: { home_new30: 148, home_open30: 88, home_n: 464, home_none: 241, home_book_days: 3, home_repeat: 96, re_new30: 111 },
  insp: { done90: 300, n: 315, won: 93, no_quote: 136, win_days: 3, quote_days: 0 },
  open: { n: 364, value: 2844312, over30: 227 }, tools: { app: 25, arcsite: 140, smarterlaunch: 32 },
  jobs: { home: jobs, re: jobs }, done: { home: { n: 217, days: 7, days90: 18 }, re: { n: 91, days: 5, days90: 9.2 } },
  wdi: { n: 349, sold: 89, sold_value: 275261, sold_days: 7, order_days: 2, reinspect90: 30, re_proposals30: 34 },
  next: { home_visits: 9, re_visits: 12, electrician: 3, callbacks_booked: 7 },
  keep: { callbacks30: 54, reviews30: 58, stars: 4.9, material_logs: 1 },
  agents: { wdis90: 323, tagged: 285, agents: 203, from_repeat: 171, new_agents: 113 },
  sentricon: { first_year: 176, ends90: 49, past_n: 143, past_paid: 3, past_free: 17 },
};
const keys: StreamKey[] = ['home', 're'];

describe('process map', () => {
  it('writes numbers the way people read them', () => {
    expect([money(2844312), money(56483), money(4087), money(405), money(999_700)]).toEqual(['$2.84M', '$56K', '$4.1K', '$405', '$1.00M']);
    expect([days(0), days(1), days(3), days(null)]).toEqual(['same day', '1 day', '3 days', 'no data yet']);
    expect(pct(5, 0)).toBe(0);
    expect(wrap('Repeat and referral', 14)).toEqual(['Repeat and', 'referral']);
  });
  it('adds the waits of each stream', () => {
    expect(typicalDays('home', m)).toBe(13);
    expect(typicalDays('re', m)).toBe(14);
  });
  it('points every finding at a step on the map that is marked stuck', () => {
    for (const k of keys) for (const f of findings(k, m)) expect(STREAMS[k].steps.find(x => x.id === f.step)?.stuck).toBe(true);
    expect(findings('home', m).map(f => f.big)).toEqual(['52%', '43%', '$2.84M']);
    expect(findings('re', m)[0].big).toBe('3 of 143');
  });
  it('has unique steps with phases in order, and copes with an empty job list', () => {
    const empty = { ...m, jobs: {}, done: {} };
    for (const k of keys) {
      const st = STREAMS[k].steps;
      expect(new Set(st.map(x => x.id)).size).toBe(st.length);
      expect(st.every((x, i) => i === 0 || x.phase >= st[i - 1].phase)).toBe(true);
      for (const x of st) { x.now?.(empty); x.pile?.(empty); x.wait?.(empty); }
    }
    expect(typicalDays('home', empty)).toBe(6);
  });
  it('drops ArcSite and SmarterLaunch after the switch', () => {
    for (const k of keys) for (const x of STREAMS[k].steps) {
      const later = software(x, true);
      expect(later.some(n => n === 'ArcSite' || n === 'SmarterLaunch')).toBe(false);
      expect(new Set(later).size).toBe(later.length);
    }
  });
  it('keeps software boxes and dots apart and on the canvas', () => {
    for (const k of keys) for (const future of [false, true]) {
      const st = STREAMS[k].steps, a = placeSoftware(st, future), b = ringSoftware(st, future);
      for (const p of a) {
        expect(p.x).toBeGreaterThanOrEqual(T.left); expect(p.x + 144).toBeLessThanOrEqual(stepX(st.length - 1) + T.box);
        for (const q of a) if (p !== q && p.y === q.y) expect(Math.abs(p.x - q.x)).toBeGreaterThanOrEqual(144);
      }
      for (const p of b) {
        expect(Math.hypot((p.x - C.cx) / C.rx, (p.y - C.cy) / C.ry)).toBeLessThan(0.8);
        for (const q of b) if (p !== q) expect(Math.abs(p.x - q.x) > 60 || Math.abs(p.y - q.y) > 24).toBe(true);
      }
    }
  });
});
