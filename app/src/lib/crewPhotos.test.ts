import { describe, expect, it } from 'vitest';
import { photoState } from './crewPhotos';

const p = (photos: number, first: string | null, last: string | null) => ({ photos, first, last, url: 'u', camera: 'c' });
describe('photoState', () => {
  it('nothing loaded', () => expect(photoState(undefined, false)).toBeNull());
  it('no CompanyCam job', () => expect(photoState({ none: true }, false)?.noJob).toBe(true));
  it('no photos yet', () => expect(photoState(p(0, null, null), false)).toMatchObject({ before: false, after: false, text: 'Take before photos when you get there.' }));
  it('before only', () => expect(photoState(p(3, '2026-12-15T14:00:00Z', '2026-12-15T14:05:00Z'), true)).toMatchObject({ before: true, after: false, text: 'Still need after photos.' }));
  it('short finished job: photos 20 min apart count as before and after (William, Dec 18)', () =>
    expect(photoState(p(10, '2026-12-18T14:03:00Z', '2026-12-18T14:23:00Z'), true)).toMatchObject({ before: true, after: true }));
  it('still working: 20 min apart is not an after yet', () =>
    expect(photoState(p(10, '2026-12-18T14:03:00Z', '2026-12-18T14:23:00Z'), false)).toMatchObject({ before: true, after: false }));
  it('before and after 30+ min apart', () => expect(photoState(p(6, '2026-12-15T14:00:00Z', '2026-12-15T16:30:00Z'), true)).toMatchObject({ before: true, after: true }));
});
