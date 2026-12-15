import { describe, expect, it } from 'vitest';
import { HEADING, REP_DOC_PATH, docPath, newId, pendingCount, plainNote, repPhotoBlocks } from './repPhotos';

const uid = 'a3f1c2d4-1111-4222-8333-944455556666';

describe('rep photos on the customer copy', () => {
  it('only uploaded photos go on, under the heading, with the note', () => {
    const b = repPhotoBlocks([
      { id: '1766000000000-1', note: 'Split beam over the pier', path: `${uid}/1766000000000-1.jpg` },
      { id: '1766000000001-2', note: 'not uploaded yet' },
    ], HEADING.proposal);
    expect(b).toEqual([
      { kind: 'h', text: 'What We Saw at Your Home' },
      { kind: 'seen', text: '', photos: [{ path: `rep/${uid}/1766000000000-1.jpg`, caption: 'Split beam over the pier' }] },
    ]);
  });
  it('nothing when there are no uploaded photos', () => {
    expect(repPhotoBlocks(undefined, HEADING.report)).toEqual([]);
    expect(repPhotoBlocks([{ id: 'x', note: 'a' }], HEADING.report)).toEqual([]);
  });
  it('paths match what the server accepts', () => {
    const id = newId();
    expect(REP_DOC_PATH.test(docPath({ id, note: '', path: `${uid}/${id}.jpg` }))).toBe(true);
    expect(REP_DOC_PATH.test(`rep/../past-work/x.jpg`)).toBe(false);
  });
  it('notes become plain text the PDF can draw', () => {
    expect(plainNote('  Don’t   step — “soft”  ')).toBe('Don\'t step - "soft"');
    expect(plainNote('x'.repeat(300))).toHaveLength(200);
  });
  it('counts photos still waiting to upload', () => {
    expect(pendingCount([{ id: 'a', note: '' }, { id: 'b', note: '', path: 'p' }])).toBe(1);
  });
});
