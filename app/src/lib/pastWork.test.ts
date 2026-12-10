import { describe, expect, it } from 'vitest';
import { captionOf, groupPhotos, matchGroups, photosForItem, pickFolder, type Photo } from './pastWork';

const ph = (folder_key: Photo['folder_key'], n: number, kind: Photo['kind'] = 'image'): Photo =>
  ({ id: `${folder_key}${n}`, folder_key, name: `${n}.jpg`, kind, storage_path: `${folder_key}/${n}.jpg`, sp_modified: `2026-12-${String(n).padStart(2, '0')}` });

describe('past work photos', () => {
  it('matches folders to the work quoted', () => {
    expect(matchGroups(['Full Encapsulation (with foam board insulation)', 'Dehumidifier (with electrician)'])).toEqual(['encap', 'dehu', 'dehu_stats']);
    expect(matchGroups(['Supplemental Beam (6x6x8)', 'Push Pier', 'Sump Pump (no electrician)', 'YCS Wood Cleaner'])).toEqual(['beam', 'piers', 'drainage', 'fungus']);
    expect(matchGroups(['Dehumidifier Maintenance', 'Talent Plus'])).toEqual([]);
  });

  it('puts two photos under the first matching item, beams as before and after, skipping groups turned off', () => {
    const photos = [ph('encap', 1), ph('encap', 2), ph('encap', 3), ph('beam_before', 1), ph('beam_before', 2), ph('beam_after', 4), ph('videos', 6, 'video')];
    expect(groupPhotos(photos, 'encap').map(p => p.path)).toEqual(['encap/3.jpg', 'encap/2.jpg']);
    expect(groupPhotos(photos, 'beam').map(p => p.caption)).toEqual(['Before: 2', 'After: 4']);
    const used = new Set<string>();
    expect(photosForItem(photos, 'Full Encapsulation (with foam board insulation)', used)?.group).toBe('encap');
    expect(photosForItem(photos, 'Encapsulation repair', used)).toBeNull(); // encap already shown
    expect(photosForItem(photos, 'Push Pier', used)).toBeNull();           // no pier photos yet
    expect(photosForItem(photos, 'Supplemental Beam (6x6x8)', used, ['beam'])).toBeNull();
    expect(photosForItem(photos, 'Supplemental Beam (6x6x8)', used)?.photos).toHaveLength(2);
  });

  it('captions from file names and shows a before/after set from one job', () => {
    expect(captionOf('Job 1 before - fungus on joist.jpg')).toBe('Before - fungus on joist');
    expect(captionOf('New pressure-treated beam.JPG')).toBe('New pressure-treated beam');
    const f = (name: string, d: number): Photo => ({ id: name, folder_key: 'fungus', name, kind: 'image', storage_path: `fungus/${d}xxxxx.jpg`, sp_modified: `2026-12-${String(d).padStart(2, '0')}` });
    const list = [f('Fungicide treatment being sprayed.jpg', 9), f('Job 1 after - clean joists.jpg', 1), f('Job 1 after - clean joist close-up.jpg', 2),
      f('Job 1 before - fungus on joist.jpg', 3), f('Job 1 before - fungus on subfloor.jpg', 4), f('Job 1 before - heavy fungus.jpg', 5),
      f('Job 2 before - rhizomorphs.jpg', 6), f('Job 2 after treatment.jpg', 7)];
    expect(pickFolder(list, 4).map(p => p.name)).toEqual(['Job 1 before - fungus on subfloor.jpg', 'Job 1 before - heavy fungus.jpg',
      'Job 1 after - clean joist close-up.jpg', 'Job 1 after - clean joists.jpg']);
    const plain = [f('A.jpg', 1), f('B.jpg', 2), f('C.jpg', 3)];
    expect(pickFolder(plain, 2).map(p => p.name)).toEqual(['C.jpg', 'B.jpg']);
  });
});
