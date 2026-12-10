import { describe, expect, it } from 'vitest';
import { matches } from './search';

describe('search matching', () => {
  it('needs every word', () => {
    expect(matches(['Jane Smith', '12 Oak St, Norfolk'], 'smith oak')).toBe(true);
    expect(matches(['Jane Smith', '12 Oak St, Norfolk'], 'smith pine')).toBe(false);
  });
  it('finds a proposal number with or without #', () => {
    expect(matches([1042, 'Jane Smith'], '#1042')).toBe(true);
  });
  it('finds a phone typed any way', () => {
    expect(matches(['(757) 555-0142'], '7575550142')).toBe(true);
    expect(matches(['757-555-0142'], '555-0142')).toBe(true);
  });
  it('finds nothing for an empty search', () => {
    expect(matches(['anything'], '  ')).toBe(false);
  });
});
