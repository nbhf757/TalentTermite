import { describe, expect, it } from 'vitest';
import { canSaveDraft, draftChanged, draftLabel } from './proposalDrafts';

describe('proposal drafts', () => {
  it('labels a draft by name and address', () => {
    expect(draftLabel({ first_name: ' Nina ', last_name: 'DeWalt', address: '14 Channing Ave', city: 'Portsmouth' }))
      .toEqual({ customer: 'Nina DeWalt', address: '14 Channing Ave, Portsmouth' });
  });
  it('needs a name or an address, nothing else (no inspection, no work items)', () => {
    expect(canSaveDraft({})).toBe(false);
    expect(canSaveDraft({ first_name: '  ' })).toBe(false);
    expect(canSaveDraft({ last_name: 'DeWalt' })).toBe(true);
    expect(canSaveDraft({ address: '14 Channing Ave' })).toBe(true);
  });
  it('knows when the draft is out of date', () => {
    expect(draftChanged('a')).toBe(true);
    expect(draftChanged('a', 'a')).toBe(false);
    expect(draftChanged('b', 'a')).toBe(true);
  });
});
