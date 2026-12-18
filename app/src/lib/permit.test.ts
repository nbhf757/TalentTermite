import { describe, expect, it } from 'vitest';
import { needsPermit, withAutoPermit, permitLocked } from './permit';

const names: Record<string, string> = { b: 'Beam', p: 'Pier Rebuild (with footer)', pp: 'Push Pier', s: 'Strong Post', j: 'Floor Joist 2x8x12', permit: 'Pull Permit', old: 'Permit' };
const nameOf = (id: string) => names[id];
let n = 0; const key = () => `k${++n}`;

describe('needsPermit', () => {
  it('pier items and beam replacement', () => {
    expect(needsPermit('Pier Modification / Shim')).toBe(true);
    expect(needsPermit('Push Pier')).toBe(true);
    expect(needsPermit('Beam')).toBe(true);
    expect(needsPermit('Beam', 'replace')).toBe(true);
    expect(needsPermit('Beam', 'reinforce')).toBe(false);
    expect(needsPermit('Supplemental Beam (6x6x8)')).toBe(false);
    expect(needsPermit('Strong Post')).toBe(false);
    expect(needsPermit('Floor Joist 2x8x12')).toBe(false);
  });
});

describe('withAutoPermit', () => {
  it('adds the permit once when piers or a beam replacement are on', () => {
    const a = withAutoPermit([{ key: '1', itemId: 'p', qty: null }], nameOf, 'permit', key);
    expect(a).toHaveLength(2);
    expect(a[1]).toMatchObject({ itemId: 'permit', qty: 1, autoPermit: true });
    expect(withAutoPermit(a, nameOf, 'permit', key)).toBe(a); // no second one
    const b = withAutoPermit([{ key: '1', itemId: 'b', qty: 2 }], nameOf, 'permit', key);
    expect(b.map(l => l.itemId)).toEqual(['b', 'permit']);
  });
  it('leaves other work alone', () => {
    const l = [{ key: '1', itemId: 'j', qty: 1 }, { key: '2', itemId: 'b', qty: 1, variant: 'reinforce' }];
    expect(withAutoPermit(l, nameOf, 'permit', key)).toBe(l);
  });
  it('removes the automatic permit when the pier or beam replacement goes', () => {
    const a = withAutoPermit([{ key: '1', itemId: 'b', qty: 1 }], nameOf, 'permit', key);
    const reinforce = a.map(l => (l.itemId === 'b' ? { ...l, variant: 'reinforce' } : l));
    expect(withAutoPermit(reinforce, nameOf, 'permit', key).map(l => l.itemId)).toEqual(['b']);
  });
  it('keeps a permit the rep added by hand', () => {
    const l = [{ key: '1', itemId: 'j', qty: 1 }, { key: '2', itemId: 'permit', qty: 1 }];
    expect(withAutoPermit(l, nameOf, 'permit', key)).toBe(l);
  });
  it('counts the old "Permit" item as the permit (cached prices)', () => {
    const l = [{ key: '1', itemId: 'p', qty: 1 }, { key: '2', itemId: 'old', qty: 1 }];
    expect(withAutoPermit(l, nameOf, 'permit', key)).toBe(l);
  });
  it('locks the permit while piers are on', () => {
    expect(permitLocked([{ key: '1', itemId: 'pp', qty: 1 }], nameOf)).toBe(true);
    expect(permitLocked([{ key: '1', itemId: 'j', qty: 1 }], nameOf)).toBe(false);
  });
});
