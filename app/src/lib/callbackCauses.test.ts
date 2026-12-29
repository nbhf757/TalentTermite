import { describe, expect, it } from 'vitest';
import { CALLBACK_CAUSES } from './board';
import { CAUSES, checkSuggestion, needsSort, noteKey, promptText, spread, toCallback } from '../../../supabase/functions/callback-causes/rules';

const row = (raw: Record<string, unknown>) => toCallback({ appointment_id: '9', day: '2026-12-22', type_name: 'Reservice- External Factors', raw });

describe('nightly callback causes', () => {
  it('uses the same causes as the Service tab, so Accept always saves a real one', () => {
    expect([...CAUSES]).toEqual(CALLBACK_CAUSES);
  });
  it('skips callbacks a person already tagged and the one-time December sort, and re-reads when notes change', async () => {
    const a = await noteKey(row({ appointmentNotes: 'gap by AC' })), b = await noteKey(row({ appointmentNotes: 'gap by AC', notes: 'Sealed it' }));
    expect(a).not.toBe(b);
    const none = new Set<string>();
    expect(needsSort('9', a, none, new Map())).toBe(true);
    expect(needsSort('9', a, new Set(['9']), new Map())).toBe(false);
    expect(needsSort('9', a, none, new Map([['9', { note_key: a }]]))).toBe(false);
    expect(needsSort('9', b, none, new Map([['9', { note_key: a }]]))).toBe(true);
    expect(needsSort('9', b, none, new Map([['9', { note_key: null }]]))).toBe(false);
  });
  it('says so when nothing is written, and passes along how Ian labeled similar visits', () => {
    const t = promptText(row({}), [], [{ type: 'x', notes: 'Station hit by mower', cause: 'Customer expectations or customer-caused', note: '' }]);
    expect(t).toContain('Why the visit was booked: (nothing written)');
    expect(t).toContain('- Station hit by mower => Customer expectations or customer-caused');
  });
  it('drops an answer that is not on the lists', () => {
    const ok = { cause: 'Other', issue: 'Vents', confidence: 'low', reason: 'x' };
    expect(checkSuggestion(ok)).toEqual(ok);
    expect(checkSuggestion({ ...ok, cause: 'Lazy crew' })).toBeNull();
    expect(checkSuggestion(null)).toBeNull();
  });
  it('spreads photos over the visit, keeping first and last', () => {
    expect(spread([1, 2, 3, 4, 5, 6, 7], 4)).toEqual([1, 3, 5, 7]);
    expect(spread([1, 2], 4)).toEqual([1, 2]);
  });
});
