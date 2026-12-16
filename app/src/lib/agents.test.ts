import { describe, expect, it } from 'vitest';
import { alreadyClaimed, byWeek, weekLabel, type AgentRow, type Claim } from './agents';

const a = (agent: string, first_day: string): AgentRow => ({ flag_id: agent, agent, brokerage: null, first_day, how: 'special', wdis: 1, last_wdi: first_day });

describe('agent lists', () => {
  it('labels weeks', () => {
    expect(weekLabel('2026-12-14', '2026-12-14')).toBe('This week');
    expect(weekLabel('2026-12-07', '2026-12-14')).toBe('Last week');
    expect(weekLabel('2026-11-30', '2026-12-14')).toBe('Week of Nov 30');
  });
  it('groups agents by the week they became new, newest first', () => {
    const weeks = [{ week: '2026-12-14', mine: 1, all: 3 }, { week: '2026-12-07', mine: 1, all: 2 }, { week: '2026-11-30', mine: 0, all: 1 }];
    const g = byWeek([a('Ally', '2026-12-15'), a('Bo', '2026-12-08'), a('Cy', '2026-10-01')], weeks);
    expect(g.map(x => [x.week, x.agents.map(y => y.agent)])).toEqual([['2026-12-14', ['Ally']], ['2026-12-07', ['Bo']], ['older', ['Cy']]]);
  });
  it('knows a claimed agent unless the claim was declined', () => {
    const c = (flag_id: string, status: Claim['status']): Claim => ({ id: flag_id + status, created_at: '', agent_name: '', brokerage: null, contact: null, note: null, flag_id, credited_to: null, status, decision_note: null });
    expect(alreadyClaimed([c('1', 'pending')], '1')).toBe(true);
    expect(alreadyClaimed([c('1', 'declined')], '1')).toBe(false);
    expect(alreadyClaimed([c('2', 'approved')], '1')).toBe(false);
  });
});
