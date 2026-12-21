import { describe, expect, it } from 'vitest';
import { groupByDay, roomLeft, toggle, type CcPhoto } from './ccPhotos';

const ph = (id: string, at: string): CcPhoto => ({ id, at, by: 'Ricky', note: '', thumb: 't', web: 'w' });

describe('CompanyCam picker', () => {
  it('checks in tap order and never past the room left', () => {
    let c: string[] = [];
    c = toggle(c, 'a', 2); c = toggle(c, 'b', 2); c = toggle(c, 'c', 2);
    expect(c).toEqual(['a', 'b']);
    c = toggle(c, 'a', 2);
    expect(c).toEqual(['b']);
  });
  it('room left counts photos already on the proposal', () => {
    expect(roomLeft([{ id: '1', note: '' }, { id: '2', note: '' }])).toBe(10);
    expect(roomLeft(undefined)).toBe(12);
  });
  it('groups newest-first photos by day in Talent time', () => {
    const g = groupByDay([ph('1', '2026-12-18T20:00:00Z'), ph('2', '2026-12-18T15:00:00Z'), ph('3', '2026-12-19T03:00:00Z')]);
    // 03:00Z on the 19th is still Dec 18 in Virginia
    expect(g.map(x => [x.day, x.photos.length])).toEqual([['Dec 18, 2026', 3]]);
  });
});
