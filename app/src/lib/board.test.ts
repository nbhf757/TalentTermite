import { describe, expect, it } from 'vitest';
import { callbackSummary, miles, monthPace, monthWorkdays, rankFill, summarizeDays, workdays, type DayCrew, type Fill } from './board';

const row = (day: string, crew: string, v: number, extra: Partial<DayCrew> = {}): DayCrew => ({
  day, crew, crew_kind: 'crew', appts: 1, cancelled: 0, booked_value: v, cancelled_value: 0, booked_minutes: 60, reservices: 0, center_lat: null, center_lng: null, ...extra,
});
const fill = (id: string, value: number, extra: Partial<Fill> = {}): Fill => ({
  subscription_id: id, customer_id: id, customer_name: id, address: null, city: null, lat: null, lng: null, phone: null,
  service_type: 'General Service- Crawl', why: 'No Appointment', value, sold_on: '2026-12-01', ...extra,
});

describe('board', () => {
  it('lists weekdays and skips Christmas', () => {
    expect(workdays('2026-12-24', 3)).toEqual(['2026-12-24', '2026-12-28', '2026-12-29']);
  });
  it('counts December 2026 workdays without Christmas', () => {
    expect(monthWorkdays('2026-12-13').length).toBe(22);
    expect(monthWorkdays('2026-11-01')).not.toContain('2026-11-26');
  });
  it('totals each day and splits crews from everyone else', () => {
    const s = summarizeDays([row('2026-12-14', 'Damage Control', 4000), row('2026-12-14', 'Pest', 900), row('2026-12-14', 'Pest', 100, { cancelled_value: 50 })], ['2026-12-14']);
    expect(s[0].total).toBe(5000);
    expect(s[0].other).toBe(1000);
    expect(s[0].crews['Damage Control']?.booked_value).toBe(4000);
    expect(s[0].cancelledValue).toBe(50);
  });
  it('projects the month as done plus booked', () => {
    const p = monthPace([row('2026-12-01', 'Damage Control', 100000), row('2026-12-14', 'Damage Control', 50000), row('2027-01-04', 'Damage Control', 9)], '2026-12-14', 567000);
    expect(p.projected).toBe(150000);
    expect(p.gap).toBe(417000);
    expect(p.workdaysLeft).toBe(13);
  });
  it('measures miles', () => {
    expect(Math.round(miles({ lat: 36.85, lng: -76.29 }, { lat: 36.85, lng: -75.98 }))).toBe(17);
  });
  it('ranks fill work by value, skips outdoor work on a rain day', () => {
    const list = [fill('a', 500), fill('b', 4000, { service_type: 'French Drain' }), fill('c', 2000)];
    expect(rankFill(list, null).map(f => f.subscription_id)).toEqual(['b', 'c', 'a']);
    expect(rankFill(list, null, { day: 'x', precip_prob: 80, precip_in: 0.5, wind_mph: 5 }).map(f => f.subscription_id)).toEqual(['c', 'a']);
  });
  it('summarizes callbacks by cause and crew', () => {
    const s = callbackSummary([
      { appointment_id: '1', day: 'd', type_name: 'Reservice', tech_name: null, crew: 'Damage Control', customer_name: null, address: null, city: null, notes: null, cause: 'Other', tag_note: null },
      { appointment_id: '2', day: 'd', type_name: 'Reservice', tech_name: null, crew: 'Damage Control', customer_name: null, address: null, city: null, notes: null, cause: null, tag_note: null },
    ]);
    expect(s).toMatchObject({ total: 2, untagged: 1, byCrew: { 'Damage Control': 2 }, byCause: { Other: 1, 'Not tagged yet': 1 } });
  });
});
