import { describe, expect, it } from 'vitest';
import { caption, dayPhotos, findProject, nyDay, photoUrl, type CcPhoto } from '../../../supabase/functions/submit-wdi/companycam';

const proj = (id: string, street: string, city = 'Norfolk') => ({ id, address: { street_address_1: street, city } });
const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const photo = (id: string, iso: string, extra: Partial<CcPhoto> = {}): CcPhoto => ({
  id, captured_at: ts(iso), uris: [{ type: 'original', url: `o/${id}` }, { type: 'web', url: `w/${id}` }, { type: 'web_annotation', url: `wa/${id}` }], ...extra,
});

describe('CompanyCam photos for the WDI email', () => {
  it('finds the job by house number and street, city breaks ties', async () => {
    const calls: string[] = [];
    const get = async (p: string) => { calls.push(p); return [proj('a', '1234 Oak Ridge Rd'), proj('b', '123 Oak Ridge Rd', 'Chesapeake'), proj('c', '123 Oak Ridge Road', 'Norfolk')]; };
    expect((await findProject(get, '123 Oak Ridge Rd', 'Norfolk'))?.id).toBe('c');
    expect((await findProject(get, '123 Oak Ridge Rd', null))?.id).toBe('b');
    expect(decodeURIComponent(calls[0])).toContain('query=123 oak');
    expect(await findProject(get, 'Lot 4 Oak Ridge', null)).toBeNull();
  });

  it('keeps only that day (Eastern time), skips internal photos, oldest first', async () => {
    const page = [
      photo('late', '2026-12-04T02:30:00Z'),            // 9:30 PM Dec 3 in Virginia
      photo('early', '2026-12-03T14:00:00Z'),
      photo('hidden', '2026-12-03T15:00:00Z', { internal: true }),
      photo('nextday', '2026-12-04T06:00:00Z'),
      photo('old', '2026-11-01T14:00:00Z'),
    ];
    const got = await dayPhotos(async () => page, 'p1', '2026-12-03');
    expect(got.map(p => p.id)).toEqual(['early', 'late']);
    expect(nyDay(ts('2026-12-04T02:30:00Z'))).toBe('2026-12-03');
  });

  it('uses the marked-up web size photo and a time caption', () => {
    const p = photo('x', '2026-12-03T14:05:00Z', { description: 'Mud tubes at sill plate' });
    expect(photoUrl(p)).toBe('wa/x');
    expect(caption(p)).toBe('9:05 AM - Mud tubes at sill plate');
    expect(caption({ ...p, description: null })).toBe('9:05 AM');
  });
});
