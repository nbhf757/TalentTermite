import { describe, expect, it } from 'vitest';
import { crestFor } from './CrewCrest';

describe('crestFor', () => {
  it('finds the crest by crew name or a labeled crew', () => {
    expect(crestFor('Vanguard')).toBeTruthy();
    expect(crestFor('Damage Control')?.motto).toBe('Do it right the first time');
    expect(crestFor('Damage Control (William)')).toBe(crestFor('Damage Control'));
    expect(crestFor('Crawl Force (Kyle)')?.wide).toBe(true);
  });
  it('has none for other crews', () => {
    expect(crestFor('Wood crew')).toBeUndefined(); // renamed Crawl Force
    expect(crestFor('Burke (floater)')).toBeUndefined();
    expect(crestFor('Sonic')).toBeUndefined();
    expect(crestFor(null)).toBeUndefined();
  });
});
