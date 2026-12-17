import { describe, expect, it } from 'vitest';
import { feedText, firstPlaceTip, gapText, medal, multFor, nextMultText, streakTip, type GameRow, type GameRules } from './pest';

const rules: GameRules = { on_target: 5, rushed: -4, lead: 25, booked: 100, weekly_leads: 5, streak_pct: 80, challenge_bonus: 50,
  mult: [[20, 1.5], [10, 1.35], [5, 1.2]] };
const row = (tech: string, pos: number, points: number, me = false): GameRow => ({ tech, me, pos, of: 3, points, on_pct: 80,
  scored: 10, on_target: 8, rushed: 0, leads: 0, booked: 0, credit: 0, streak: 0, mult: 1, challenge_wins: 0 });

describe('pest game', () => {
  it('streak multiplier steps at 5, 10, 20 days', () => {
    expect(multFor(0, rules)).toBe(1);
    expect(multFor(4, rules)).toBe(1);
    expect(multFor(5, rules)).toBe(1.2);
    expect(multFor(12, rules)).toBe(1.35);
    expect(multFor(25, rules)).toBe(1.5);
  });
  it('tells you how far to the next multiplier', () => {
    expect(nextMultText(3, rules)).toBe('2 more days at 80%+ for 1.2× points');
    expect(nextMultText(9, rules)).toBe('1 more day at 80%+ for 1.35× points');
    expect(nextMultText(20, rules)).toBeNull();
  });
  it('gap line names the person just ahead in stops and leads', () => {
    const rows = [row('Matt Thornton', 1, 316), row('Mike Lemley', 2, 312), row('Dylan Wright', 3, 308, true)];
    expect(gapText(rows, rules)).toBe('4 points behind Mike = 1 more on-target stop or 1 counted lead.');
    const lead = [row('Dylan Wright', 1, 330, true), row('Matt Thornton', 2, 316)];
    expect(gapText(lead, rules)).toContain('14 points ahead of Matt');
  });
  it('medals and feed lines', () => {
    expect(medal(1)).toBe('🥇');
    expect(medal(4)).toBe('4');
    expect(feedText({ at: '', kind: 'sold', tech: 'Matt Thornton', amount: 6000, credit: 1200 }).rest).toBe(': $6,000 job → $1,200 sales credit');
    expect(feedText({ at: '', kind: 'streak', tech: 'Mike Lemley', amount: 10 }).rest).toBe(' hit a 10-day on-target streak');
  });
});

describe('pest game coaching', () => {
  it('tells a trailing tech how to pull into first', () => {
    const rows = [row('Matt Thornton', 1, 316), row('Mike Lemley', 2, 312), row('Dylan Wright', 3, 308, true)];
    const t = firstPlaceTip(rows, rules)!;
    expect(t.title).toBe('To pull into first');
    expect(t.body).toContain('Get 9 more points than Matt');
    expect(t.body).toContain('2 on-target stops');
    expect(t.body).toContain('1 lead (+25 each)');
  });
  it('tells the leader how far ahead they are', () => {
    const t = firstPlaceTip([row('Dylan Wright', 1, 330, true), row('Matt Thornton', 2, 316)], rules)!;
    expect(t.title).toBe("You're in first");
    expect(t.body).toContain('Matt is 14 points back');
  });
  it('streak tips', () => {
    expect(streakTip(0, 75, rules).title).toBe('Start your streak');
    expect(streakTip(0, 75, rules).body).toContain('5 workdays in a row and every point counts 1.2×');
    expect(streakTip(0, 75, rules).body).toContain('Today so far: 75%.');
    expect(streakTip(3, 90, rules).body).toContain('2 more days at 80%+ for 1.2× points');
    expect(streakTip(25, null, rules).body).toContain('top multiplier');
  });
});
