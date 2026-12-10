import { describe, expect, it } from 'vitest';
import { matchGroups, pastWorkForDoc, type Photo } from './pastWork';

const ph = (folder_key: Photo['folder_key'], n: number, kind: Photo['kind'] = 'image'): Photo =>
  ({ id: `${folder_key}${n}`, folder_key, name: `${n}.jpg`, kind, storage_path: `${folder_key}/${n}.jpg`, sp_modified: `2026-12-${String(n).padStart(2, '0')}` });

describe('past work photos', () => {
  it('matches folders to the work quoted', () => {
    expect(matchGroups(['Full Encapsulation (with foam board insulation)', 'Dehumidifier (with electrician)'])).toEqual(['encap', 'dehu', 'dehu_stats']);
    expect(matchGroups(['Supplemental Beam (6x6x8)', 'Push Pier', 'Sump Pump (no electrician)', 'YCS Wood Cleaner'])).toEqual(['beam', 'piers', 'drainage', 'fungus']);
    expect(matchGroups(['Dehumidifier Maintenance', 'Talent Plus'])).toEqual([]);
  });

  it('picks the newest photos, pairs beams before/after, skips videos and groups turned off', () => {
    const photos = [ph('encap', 1), ph('encap', 2), ph('encap', 3), ph('encap', 4), ph('encap', 5),
      ph('beam_before', 1), ph('beam_before', 2), ph('beam_before', 3), ph('beam_after', 4), ph('videos', 6, 'video')];
    const d = pastWorkForDoc(photos, ['encap', 'beam', 'piers']);
    expect(d.map(g => g.group)).toEqual(['encap', 'beam']); // piers has no photos yet
    expect(d[0].photos.map(p => p.path)).toEqual(['encap/5.jpg', 'encap/4.jpg', 'encap/3.jpg', 'encap/2.jpg']);
    expect(d[1].photos.map(p => p.caption)).toEqual(['Before', 'Before', 'After']);
    expect(pastWorkForDoc(photos, ['encap', 'beam'], ['encap']).map(g => g.group)).toEqual(['beam']);
  });
});
